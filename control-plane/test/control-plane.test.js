import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import worker from '../src/index.js';

const schema = readFileSync(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8');
const ADMIN_TOKEN = 'test-control-token-'.padEnd(48, 'x');

class D1Statement {
  constructor(database, sql) { this.database = database; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  first() { return this.database.prepare(this.sql).get(...this.values) ?? null; }
  all() { return { results: this.database.prepare(this.sql).all(...this.values) }; }
  run() {
    const result = this.database.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
}

function setup() {
  const database = new DatabaseSync(':memory:');
  database.exec(schema);
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const privateJwk = privateKey.export({ format: 'jwk' });
  const publicJwk = publicKey.export({ format: 'jwk' });
  const env = {
    DB: { prepare: (sql) => new D1Statement(database, sql) },
    ADMIN_API_TOKEN: ADMIN_TOKEN,
    LICENSE_PRIVATE_JWK: JSON.stringify(privateJwk),
    LICENSE_PUBLIC_JWK: JSON.stringify(publicJwk),
  };
  const call = async (path, { method = 'GET', body, token = ADMIN_TOKEN, headers = {} } = {}) => {
    const requestHeaders = new Headers(headers);
    if (token) requestHeaders.set('authorization', `Bearer ${token}`);
    if (body !== undefined) requestHeaders.set('content-type', 'application/json');
    const request = new Request(`https://gym-control.test${path}`, {
      method,
      headers: requestHeaders,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const response = await worker.fetch(request, env);
    return { response, body: await response.json() };
  };
  return { database, env, call, publicJwk };
}

function verifyLease(lease, publicJwk) {
  const key = createPublicKey({ key: publicJwk, format: 'jwk' });
  const signature = Buffer.from(lease.signature.replaceAll('-', '+').replaceAll('_', '/'), 'base64');
  return verify('sha256', Buffer.from(JSON.stringify(lease.payload)), { key, dsaEncoding: 'ieee-p1363' }, signature);
}

describe('Cloudflare control-plane worker', () => {
  it('allows desktop activation requests through the required CORS preflight', async () => {
    const { env } = setup();
    const response = await worker.fetch(new Request('https://gym-control.test/api/client/activate', { method: 'OPTIONS' }), env);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.match(response.headers.get('access-control-allow-headers') || '', /authorization/u);
  });

  it('requires the admin token and never returns activation or client-token hashes', async () => {
    const { call } = setup();
    const denied = await call('/api/admin/licenses', { token: '' });
    assert.equal(denied.response.status, 401);

    const created = await call('/api/admin/licenses', {
      method: 'POST',
      body: { gymName: 'نادي القوة', licenseType: 'lifetime' },
    });
    assert.equal(created.response.status, 201);
    assert.equal(created.body.license.gymName, 'نادي القوة');
    assert.equal(created.body.license.licenseType, 'lifetime');
    assert.equal(created.body.license.activated, false);
    assert.equal(typeof created.body.activationCode, 'string');
    assert.equal('activation_code_hash' in created.body.license, false);
  });

  it('consumes activation codes once and issues a verifiable 72-hour signed lease', async () => {
    const { database, call, publicJwk } = setup();
    const created = await call('/api/admin/licenses', {
      method: 'POST', body: { gymName: 'Gym One', licenseType: 'lifetime' },
    });
    const gymId = crypto.randomUUID();
    const activation = await call('/api/client/activate', {
      method: 'POST', token: '',
      body: { activationCode: created.body.activationCode, gymId },
    });
    assert.equal(activation.response.status, 200);
    assert.equal(verifyLease(activation.body.lease, publicJwk), true);
    assert.equal(Date.parse(activation.body.lease.payload.validUntil) - Date.parse(activation.body.lease.payload.issuedAt), 72 * 60 * 60 * 1000);
    assert.equal(typeof activation.body.clientToken, 'string');

    const secondUse = await call('/api/client/activate', {
      method: 'POST', token: '', body: { activationCode: created.body.activationCode, gymId: crypto.randomUUID() },
    });
    assert.equal(secondUse.response.status, 403);
    assert.equal(database.prepare('SELECT COUNT(*) AS n FROM licenses WHERE activated_gym_id = ?').get(gymId).n, 1);
  });

  it('accepts only aggregate metrics, renews leases, and denies a suspended client', async () => {
    const { call, publicJwk } = setup();
    const created = await call('/api/admin/licenses', {
      method: 'POST',
      body: { gymName: 'Monthly Gym', licenseType: 'monthly', subscriptionEndsAt: new Date(Date.now() + 30 * 86400000).toISOString() },
    });
    const gymId = crypto.randomUUID();
    const activation = await call('/api/client/activate', {
      method: 'POST', token: '', body: { activationCode: created.body.activationCode, gymId },
    });
    const headers = {
      'x-gym-license-id': activation.body.licenseId,
      'x-gym-id': gymId,
      authorization: `Bearer ${activation.body.clientToken}`,
    };
    const heartbeat = await call('/api/client/heartbeat', {
      method: 'POST', token: '', headers,
      body: { metrics: { membersTotal: 80, membersActive: 61, attendanceToday: 24, subscriptionsActive: 55 } },
    });
    assert.equal(heartbeat.response.status, 200);
    assert.equal(verifyLease(heartbeat.body.lease, publicJwk), true);

    const piiAttempt = await call('/api/client/heartbeat', {
      method: 'POST', token: '', headers,
      body: { metrics: { membersTotal: 80, membersActive: 61, attendanceToday: 24, subscriptionsActive: 55, memberNames: ['private'] } },
    });
    assert.equal(piiAttempt.response.status, 400);
    assert.equal(piiAttempt.body.error.code, 'INVALID_METRICS');

    const suspended = await call(`/api/admin/licenses/${activation.body.licenseId}/actions`, {
      method: 'POST', body: { action: 'suspend' },
    });
    assert.equal(suspended.body.license.status, 'suspended');
    const deniedHeartbeat = await call('/api/client/heartbeat', { method: 'POST', token: '', headers, body: {} });
    assert.equal(deniedHeartbeat.response.status, 403);
    assert.equal(deniedHeartbeat.body.error.code, 'LICENSE_INACTIVE');
  });

  it('does not let a monthly license be created without a future end date', async () => {
    const { call } = setup();
    const result = await call('/api/admin/licenses', {
      method: 'POST', body: { gymName: 'Gym Two', licenseType: 'monthly', subscriptionEndsAt: '2000-01-01T00:00:00Z' },
    });
    assert.equal(result.response.status, 400);
    assert.equal(result.body.error.code, 'INVALID_EXPIRY');
  });
});
