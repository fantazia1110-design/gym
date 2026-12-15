import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import worker, { LicenseStatusHub } from '../src/index.js';

const initialSchema = readFileSync(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8');
const migration2 = readFileSync(new URL('../migrations/0002_unique_gym_names_and_activation_history.sql', import.meta.url), 'utf8');
const migration3 = readFileSync(new URL('../migrations/0003_control_audit.sql', import.meta.url), 'utf8');
const schema = `${initialSchema}\n${migration2}\n${migration3}`;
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
    DB: {
      prepare: (sql) => new D1Statement(database, sql),
      batch: async (statements) => {
        database.exec('BEGIN');
        try {
          const results = statements.map((statement) => {
            const result = database.prepare(statement.sql).run(...statement.values);
            return { meta: { changes: Number(result.changes) } };
          });
          database.exec('COMMIT');
          return results;
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
      },
    },
    ADMIN_API_TOKEN: ADMIN_TOKEN,
    LICENSE_PRIVATE_JWK: JSON.stringify(privateJwk),
    LICENSE_PUBLIC_JWK: JSON.stringify(publicJwk),
  };
  const licenseHubEvents = [];
  env.LICENSE_HUB = {
    idFromName: (name) => name,
    get: (id) => ({ fetch: async (input, init) => {
      const request = new Request(input, init);
      licenseHubEvents.push({ id, event: await request.json() });
      return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
    } }),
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
  return { database, env, call, publicJwk, licenseHubEvents };
}

function verifyLease(lease, publicJwk) {
  const key = createPublicKey({ key: publicJwk, format: 'jwk' });
  const signature = Buffer.from(lease.signature.replaceAll('-', '+').replaceAll('_', '/'), 'base64');
  return verify('sha256', Buffer.from(JSON.stringify(lease.payload)), { key, dsaEncoding: 'ieee-p1363' }, signature);
}

describe('Cloudflare control-plane worker', () => {
  it('broadcasts license state only to authenticated Durable Object sockets', async () => {
    const delivered = [];
    const state = { getWebSockets: () => [
      { deserializeAttachment: () => ({ authenticated: true }), send: (message) => delivered.push(JSON.parse(message)) },
      { deserializeAttachment: () => ({ authenticated: false }), send: (message) => delivered.push(JSON.parse(message)) },
    ] };
    const hub = new LicenseStatusHub(state, {});
    const response = await hub.fetch(new Request('https://license-hub.internal/notify', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'blocked' }),
    }));
    assert.equal(response.status, 200);
    assert.deepEqual(delivered, [{ type: 'blocked' }]);
    assert.equal((await response.json()).delivered, 1);
  });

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
    const proxyFallback = await call('/api/admin/licenses', { token: '', headers: { 'x-hg-admin-token': ADMIN_TOKEN } });
    assert.equal(proxyFallback.response.status, 200);

    const created = await call('/api/admin/licenses', {
      method: 'POST',
      body: { gymName: 'نادي القوة', licenseType: 'lifetime' },
    });
    assert.equal(created.response.status, 201);
    assert.equal(created.body.license.gymName, 'نادي القوة');
    assert.equal(created.body.license.licenseType, 'lifetime');
    assert.equal(created.body.license.activated, false);
    assert.equal(created.body.license.everActivated, false);
    assert.equal(typeof created.body.activationCode, 'string');
    assert.equal('activation_code_hash' in created.body.license, false);
  });

  it('preserves legacy duplicate licenses while assigning safe unique keys', () => {
    const database = new DatabaseSync(':memory:');
    database.exec(initialSchema);
    database.prepare(`INSERT INTO licenses (id, gym_name, license_type, created_at, updated_at) VALUES (?, ?, 'lifetime', ?, ?)`).run('11111111-1111-4111-8111-111111111111', 'HOSSAM', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    database.prepare(`INSERT INTO licenses (id, gym_name, license_type, created_at, updated_at) VALUES (?, ?, 'lifetime', ?, ?)`).run('22222222-2222-4222-8222-222222222222', 'hossam', '2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z');
    database.exec(migration2);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM licenses').get().count, 2);
    const keys = database.prepare('SELECT gym_name_key FROM licenses ORDER BY created_at').all().map((row) => row.gym_name_key);
    assert.equal(keys[0], 'hossam');
    assert.match(keys[1], /^hossam#legacy-/u);
    database.close();
  });

  it('rejects duplicate gym names despite case and spacing, while flagging preserved historical duplicates', async () => {
    const { database, call } = setup();
    const first = await call('/api/admin/licenses', {
      method: 'POST', body: { gymName: 'ATLAS  FITNESS', licenseType: 'lifetime' },
    });
    assert.equal(first.response.status, 201);
    const duplicate = await call('/api/admin/licenses', {
      method: 'POST', body: { gymName: '  atlas fitness  ', licenseType: 'lifetime' },
    });
    assert.equal(duplicate.response.status, 409);
    assert.equal(duplicate.body.error.code, 'DUPLICATE_GYM_NAME');
    assert.match(duplicate.body.error.message, /اسم الجيم مسجّل/u);
    database.prepare(`INSERT INTO licenses (id, gym_name, gym_name_key, license_type, status, created_at, updated_at) VALUES (?, ?, ?, 'lifetime', 'revoked', ?, ?)`).run('22222222-2222-4222-8222-222222222222', 'atlas fitness', 'atlas fitness#legacy-22222222', '2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z');
    const list = await call('/api/admin/licenses');
    assert.ok(list.body.licenses.every((license) => license.duplicateNameCount === 2));
    database.prepare(`INSERT INTO licenses (id, gym_name, gym_name_key, license_type, status, created_at, updated_at) VALUES (?, ?, ?, 'lifetime', 'revoked', ?, ?)`).run('33333333-3333-4333-8333-333333333333', 'Gym   Legacy', 'gym   legacy#legacy-33333333', '2026-01-03T00:00:00.000Z', '2026-01-03T00:00:00.000Z');
    const legacySpacingDuplicate = await call('/api/admin/licenses', {
      method: 'POST', body: { gymName: 'gym legacy', licenseType: 'lifetime' },
    });
    assert.equal(legacySpacingDuplicate.response.status, 409);
  });

  it('requires explicit confirmation for per-license and bulk deletion, and records a non-PII audit', async () => {
    const { database, call } = setup();
    const first = await call('/api/admin/licenses', { method: 'POST', body: { gymName: 'Delete One', licenseType: 'lifetime' } });
    const second = await call('/api/admin/licenses', { method: 'POST', body: { gymName: 'Delete Two', licenseType: 'lifetime' } });
    const wrongSingle = await call(`/api/admin/licenses/${first.body.license.id}`, { method: 'DELETE', body: { confirmation: 'wrong' } });
    assert.equal(wrongSingle.response.status, 400);
    assert.equal((await call('/api/admin/licenses')).body.licenses.length, 2);

    const single = await call(`/api/admin/licenses/${first.body.license.id}`, { method: 'DELETE', body: { confirmation: 'Delete One' } });
    assert.equal(single.response.status, 200);
    assert.equal(single.body.deleted, 1);
    const wrongBulk = await call('/api/admin/licenses', { method: 'DELETE', body: { confirmation: 'yes' } });
    assert.equal(wrongBulk.response.status, 400);
    const bulk = await call('/api/admin/licenses', { method: 'DELETE', body: { confirmation: 'حذف الكل' } });
    assert.equal(bulk.response.status, 200);
    assert.equal(bulk.body.deleted, 1);
    assert.equal((await call('/api/admin/licenses')).body.licenses.length, 0);
    assert.deepEqual(database.prepare('SELECT action FROM control_audit ORDER BY action').all().map((row) => row.action), ['license_deleted', 'licenses_bulk_deleted']);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM license_audit').get().count, 0);
  });

  it('recreates a missing control audit table before single and bulk deletion', async () => {
    const { database, call } = setup();
    const first = await call('/api/admin/licenses', { method: 'POST', body: { gymName: 'Recovery One', licenseType: 'lifetime' } });
    const second = await call('/api/admin/licenses', { method: 'POST', body: { gymName: 'Recovery Two', licenseType: 'lifetime' } });

    database.exec('DROP TABLE control_audit');
    const single = await call(`/api/admin/licenses/${first.body.license.id}`, {
      method: 'DELETE', body: { confirmation: 'Recovery One' },
    });
    assert.equal(single.response.status, 200);
    assert.equal(database.prepare('SELECT action FROM control_audit').get().action, 'license_deleted');

    database.exec('DROP TABLE control_audit');
    const bulk = await call('/api/admin/licenses', { method: 'DELETE', body: { confirmation: 'حذف الكل' } });
    assert.equal(bulk.response.status, 200);
    assert.equal(bulk.body.deleted, 1);
    assert.equal(database.prepare('SELECT action FROM control_audit').get().action, 'licenses_bulk_deleted');
  });

  it('supports a secure remember-me session without persisting the admin token in browser storage', async () => {
    const { call } = setup();
    const login = await call('/api/admin/session', {
      method: 'POST', token: '', body: { token: ADMIN_TOKEN, remember: true },
    });
    assert.equal(login.response.status, 200);
    const setCookies = login.response.headers.getSetCookie();
    const setCookie = setCookies.find((value) => value.includes('Partitioned')) || '';
    assert.equal(setCookies.length, 2);
    assert.match(setCookie, /HttpOnly/u);
    assert.match(setCookie, /Secure/u);
    assert.match(setCookie, /SameSite=None/u);
    assert.match(setCookie, /Partitioned/u);
    assert.match(setCookie, /Max-Age=2592000/u);
    assert.ok(setCookies.some((value) => value.includes('SameSite=Strict') && value.includes('Max-Age=0')));
    const cookie = setCookie.split(';', 1)[0];
    const restored = await call('/api/admin/session', { token: '', headers: { cookie } });
    assert.equal(restored.response.status, 200);
    const licenses = await call('/api/admin/licenses', { token: '', headers: { cookie } });
    assert.equal(licenses.response.status, 200);
    const logout = await call('/api/admin/session', { method: 'DELETE', token: '', headers: { cookie } });
    assert.match(logout.response.headers.get('set-cookie') || '', /Max-Age=0/u);
  });

  it('supports a signed Arena-preview session fallback when the preview proxy strips cookies', async () => {
    const { call } = setup();
    const login = await call('/api/admin/session', {
      method: 'POST', token: '',
      // Simulate the preview proxy omitting or rewriting Origin: UI previewFallback opt-in is authoritative.
      body: { token: ADMIN_TOKEN, remember: true, previewFallback: true },
    });
    assert.equal(login.response.status, 200);
    assert.equal(typeof login.body.previewSession, 'string');
    assert.notEqual(login.body.previewSession, ADMIN_TOKEN);
    const masterTokenAsSession = await call('/api/admin/session', { token: '', headers: { 'x-hg-admin-session': ADMIN_TOKEN } });
    assert.equal(masterTokenAsSession.response.status, 401);
    const restored = await call('/api/admin/session', { token: '', headers: { 'x-hg-admin-session': login.body.previewSession } });
    assert.equal(restored.response.status, 200);
    const licenses = await call('/api/admin/licenses', { token: '', headers: { 'x-hg-admin-token': login.body.previewSession } });
    assert.equal(licenses.response.status, 200);

    const nonPreview = await call('/api/admin/session', {
      method: 'POST', token: '', headers: { origin: 'https://gym-control.test' },
      body: { token: ADMIN_TOKEN, remember: true },
    });
    assert.equal(nonPreview.body.previewSession, undefined);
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
    const licenses = await call('/api/admin/licenses');
    assert.equal(licenses.body.licenses[0].everActivated, true);

    const secondUse = await call('/api/client/activate', {
      method: 'POST', token: '', body: { activationCode: created.body.activationCode, gymId: crypto.randomUUID() },
    });
    assert.equal(secondUse.response.status, 403);
    assert.equal(database.prepare('SELECT COUNT(*) AS n FROM licenses WHERE activated_gym_id = ?').get(gymId).n, 1);
  });

  it('pushes license suspension to connected clients and denies future status checks', async () => {
    const { call, publicJwk, licenseHubEvents } = setup();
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
    const initialStatus = await call('/api/client/status', { method: 'POST', token: '', headers });
    assert.equal(initialStatus.response.status, 200);
    assert.equal(initialStatus.body.status, 'active');
    const deniedStatus = await call('/api/client/status', { method: 'POST', token: '', headers: { ...headers, authorization: 'Bearer invalid-client-token-value-over-32-chars' } });
    assert.equal(deniedStatus.response.status, 401);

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
    assert.deepEqual(licenseHubEvents.at(-1), { id: activation.body.licenseId, event: { type: 'blocked' } });
    const deniedStatusAfterSuspend = await call('/api/client/status', { method: 'POST', token: '', headers });
    assert.equal(deniedStatusAfterSuspend.response.status, 403);
    assert.equal(deniedStatusAfterSuspend.body.error.code, 'LICENSE_INACTIVE');
    const deniedHeartbeat = await call('/api/client/heartbeat', { method: 'POST', token: '', headers, body: {} });
    assert.equal(deniedHeartbeat.response.status, 403);
    assert.equal(deniedHeartbeat.body.error.code, 'LICENSE_INACTIVE');
    const reactivated = await call(`/api/admin/licenses/${activation.body.licenseId}/actions`, {
      method: 'POST', body: { action: 'reactivate' },
    });
    assert.equal(reactivated.body.license.status, 'active');
    assert.deepEqual(licenseHubEvents.at(-1), { id: activation.body.licenseId, event: { type: 'active' } });
    assert.equal((await call('/api/client/status', { method: 'POST', token: '', headers })).response.status, 200);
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
