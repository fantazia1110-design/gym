const encoder = new TextEncoder();
const OFFLINE_LEASE_MS = 72 * 60 * 60 * 1000;
const METRIC_FIELDS = ['membersTotal', 'membersActive', 'attendanceToday', 'subscriptionsActive'];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function fail(code, message, status = 400) {
  return json({ ok: false, error: { code, message } }, status);
}

function base64Url(bytes) {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

async function sha256(value) {
  return base64Url(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

function constantTimeEqual(left, right) {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

async function readJson(request, maxBytes = 16_384) {
  const text = await request.text();
  if (encoder.encode(text).byteLength > maxBytes) throw new Error('REQUEST_TOO_LARGE');
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('INVALID_JSON');
    return data;
  } catch {
    throw new Error('INVALID_JSON');
  }
}

function validId(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
}

function dateIso(value) {
  if (typeof value !== 'string' || value.length > 40) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function randomToken(bytes = 32) {
  const value = crypto.getRandomValues(new Uint8Array(bytes));
  return base64Url(value);
}

async function requireAdmin(request, env) {
  const expected = env.ADMIN_API_TOKEN;
  const supplied = request.headers.get('authorization')?.replace(/^Bearer\s+/iu, '') ?? '';
  return typeof expected === 'string' && expected.length >= 32 && constantTimeEqual(supplied, expected);
}

async function audit(env, licenseId, action, detail = {}) {
  await env.DB.prepare(
    'INSERT INTO license_audit (id, license_id, action, detail_json, created_at) VALUES (?, ?, ?, ?, ?)',
  ).bind(crypto.randomUUID(), licenseId, action, JSON.stringify(detail), new Date().toISOString()).run();
}

function publicLicense(row, metrics = null) {
  return {
    id: row.id,
    gymName: row.gym_name,
    licenseType: row.license_type,
    status: row.status,
    subscriptionEndsAt: row.subscription_ends_at,
    activated: Boolean(row.activated_gym_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastSeenAt: row.last_seen_at,
    metrics: metrics ? {
      membersTotal: metrics.members_total,
      membersActive: metrics.members_active,
      attendanceToday: metrics.attendance_today,
      subscriptionsActive: metrics.subscriptions_active,
      updatedAt: metrics.updated_at,
    } : null,
  };
}

async function issueLease(env, license, gymId, now = Date.now()) {
  if (!env.LICENSE_PRIVATE_JWK) throw new Error('LICENSE_SIGNING_NOT_CONFIGURED');
  const issuedAt = new Date(now).toISOString();
  const leaseEnd = now + OFFLINE_LEASE_MS;
  const subscriptionEnd = license.license_type === 'monthly' ? Date.parse(license.subscription_ends_at) : Number.POSITIVE_INFINITY;
  if (license.license_type === 'monthly' && (!Number.isFinite(subscriptionEnd) || subscriptionEnd <= now)) {
    throw new Error('SUBSCRIPTION_EXPIRED');
  }
  const validUntil = new Date(Math.min(leaseEnd, subscriptionEnd)).toISOString();
  const payload = {
    licenseId: license.id,
    gymId,
    licenseType: license.license_type,
    status: 'active',
    issuedAt,
    validUntil,
    subscriptionEndsAt: license.subscription_ends_at,
  };
  const keyData = JSON.parse(env.LICENSE_PRIVATE_JWK);
  const privateKey = await crypto.subtle.importKey(
    'jwk', keyData, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'],
  );
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, privateKey, encoder.encode(JSON.stringify(payload)),
  );
  return { payload, signature: base64Url(signature) };
}

function safeMetrics(value) {
  if (value === undefined) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const suppliedFields = Object.keys(value);
  if (suppliedFields.length !== METRIC_FIELDS.length || suppliedFields.some((field) => !METRIC_FIELDS.includes(field))) return undefined;
  const output = {};
  for (const field of METRIC_FIELDS) {
    const number = value[field];
    if (!Number.isSafeInteger(number) || number < 0 || number > 1_000_000_000) return undefined;
    output[field] = number;
  }
  if (output.membersActive > output.membersTotal) return undefined;
  return output;
}

async function handleAdmin(request, env, url) {
  if (!await requireAdmin(request, env)) return fail('ADMIN_AUTH_REQUIRED', 'Control-panel authentication failed.', 401);

  if (request.method === 'GET' && url.pathname === '/api/admin/licenses') {
    const result = await env.DB.prepare(`
      SELECT l.*, m.members_total, m.members_active, m.attendance_today, m.subscriptions_active, m.updated_at AS metrics_updated_at
      FROM licenses l LEFT JOIN license_metrics m ON m.license_id = l.id
      ORDER BY l.created_at DESC LIMIT 500
    `).all();
    return json({ ok: true, licenses: (result.results ?? []).map((row) => publicLicense(row, row.metrics_updated_at ? {
      members_total: row.members_total,
      members_active: row.members_active,
      attendance_today: row.attendance_today,
      subscriptions_active: row.subscriptions_active,
      updated_at: row.metrics_updated_at,
    } : null)) });
  }

  if (request.method === 'POST' && url.pathname === '/api/admin/licenses') {
    let input;
    try { input = await readJson(request); } catch (error) {
      return fail(error.message, error.message === 'REQUEST_TOO_LARGE' ? 'Request body is too large.' : 'Invalid JSON request.');
    }
    const gymName = typeof input.gymName === 'string' ? input.gymName.trim() : '';
    const licenseType = input.licenseType;
    if (gymName.length < 2 || gymName.length > 120) return fail('INVALID_GYM_NAME', 'Gym name must be 2–120 characters.');
    if (!['lifetime', 'monthly'].includes(licenseType)) return fail('INVALID_LICENSE_TYPE', 'Choose a lifetime or monthly license.');
    const subscriptionEndsAt = licenseType === 'monthly' ? dateIso(input.subscriptionEndsAt) : null;
    if (licenseType === 'monthly' && (!subscriptionEndsAt || Date.parse(subscriptionEndsAt) <= Date.now())) {
      return fail('INVALID_EXPIRY', 'Monthly licenses need a future subscription end date.');
    }
    const id = crypto.randomUUID();
    const activationCode = randomToken(24);
    const now = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO licenses (id, gym_name, license_type, status, subscription_ends_at, activation_code_hash, created_at, updated_at)
      VALUES (?, ?, ?, 'active', ?, ?, ?, ?)
    `).bind(id, gymName, licenseType, subscriptionEndsAt, await sha256(activationCode), now, now).run();
    await audit(env, id, 'created', { licenseType, subscriptionEndsAt });
    const row = await env.DB.prepare('SELECT * FROM licenses WHERE id = ?').bind(id).first();
    return json({ ok: true, license: publicLicense(row), activationCode }, 201);
  }

  const actionMatch = url.pathname.match(/^\/api\/admin\/licenses\/([0-9a-f-]{36})\/actions$/iu);
  if (request.method === 'POST' && actionMatch) {
    const id = actionMatch[1];
    let input;
    try { input = await readJson(request); } catch (error) {
      return fail(error.message, error.message === 'REQUEST_TOO_LARGE' ? 'Request body is too large.' : 'Invalid JSON request.');
    }
    const license = await env.DB.prepare('SELECT * FROM licenses WHERE id = ?').bind(id).first();
    if (!license) return fail('LICENSE_NOT_FOUND', 'License was not found.', 404);
    const now = new Date().toISOString();
    let action = input.action;
    let detail = {};
    if (action === 'suspend' && license.status !== 'revoked') {
      await env.DB.prepare('UPDATE licenses SET status = ?, updated_at = ? WHERE id = ?').bind('suspended', now, id).run();
      action = 'suspended';
    } else if (action === 'reactivate' && license.status === 'suspended') {
      await env.DB.prepare('UPDATE licenses SET status = ?, updated_at = ? WHERE id = ?').bind('active', now, id).run();
      action = 'reactivated';
    } else if (action === 'revoke' && license.status !== 'revoked') {
      await env.DB.prepare('UPDATE licenses SET status = ?, updated_at = ? WHERE id = ?').bind('revoked', now, id).run();
      action = 'revoked';
    } else if (action === 'renew' && license.license_type === 'monthly' && license.status !== 'revoked') {
      const subscriptionEndsAt = dateIso(input.subscriptionEndsAt);
      if (!subscriptionEndsAt || Date.parse(subscriptionEndsAt) <= Date.now()) return fail('INVALID_EXPIRY', 'Choose a future subscription end date.');
      await env.DB.prepare('UPDATE licenses SET subscription_ends_at = ?, status = ?, updated_at = ? WHERE id = ?')
        .bind(subscriptionEndsAt, 'active', now, id).run();
      detail = { subscriptionEndsAt };
      action = 'renewed';
    } else if (action === 'reset-activation' && license.status !== 'revoked') {
      const activationCode = randomToken(24);
      await env.DB.prepare(`
        UPDATE licenses SET activation_code_hash = ?, activated_gym_id = NULL, client_token_hash = NULL, last_seen_at = NULL, updated_at = ? WHERE id = ?
      `).bind(await sha256(activationCode), now, id).run();
      await audit(env, id, 'activation_reset', {});
      const updated = await env.DB.prepare('SELECT * FROM licenses WHERE id = ?').bind(id).first();
      return json({ ok: true, license: publicLicense(updated), activationCode });
    } else {
      return fail('INVALID_LICENSE_ACTION', 'That action is not allowed for the license state.', 409);
    }
    await audit(env, id, action, detail);
    const updated = await env.DB.prepare('SELECT * FROM licenses WHERE id = ?').bind(id).first();
    return json({ ok: true, license: publicLicense(updated) });
  }

  return fail('NOT_FOUND', 'Control API route not found.', 404);
}

async function handleClient(request, env, url) {
  if (request.method === 'POST' && url.pathname === '/api/client/activate') {
    if (!env.LICENSE_PRIVATE_JWK) return fail('LICENSE_SIGNING_NOT_CONFIGURED', 'License signing is not configured yet.', 503);
    let input;
    try { input = await readJson(request); } catch (error) {
      return fail(error.message, error.message === 'REQUEST_TOO_LARGE' ? 'Request body is too large.' : 'Invalid JSON request.');
    }
    if (typeof input.activationCode !== 'string' || input.activationCode.length < 24 || input.activationCode.length > 100 || !validId(input.gymId)) {
      return fail('INVALID_ACTIVATION', 'Activation code or gym identifier is invalid.');
    }
    const license = await env.DB.prepare('SELECT * FROM licenses WHERE activation_code_hash = ?').bind(await sha256(input.activationCode)).first();
    if (!license) return fail('ACTIVATION_CODE_INVALID', 'Activation code is invalid or has already been used.', 403);
    if (license.status !== 'active') return fail('LICENSE_INACTIVE', 'This license is not active.', 403);
    if (license.license_type === 'monthly' && Date.parse(license.subscription_ends_at) <= Date.now()) {
      return fail('SUBSCRIPTION_EXPIRED', 'Subscription has expired. Contact the software provider to renew.', 403);
    }
    const clientToken = randomToken(32);
    const now = new Date().toISOString();
    const activated = await env.DB.prepare(`
      UPDATE licenses SET activation_code_hash = NULL, activated_gym_id = ?, client_token_hash = ?, last_seen_at = ?, updated_at = ?
      WHERE id = ? AND activation_code_hash = ? AND activated_gym_id IS NULL
    `).bind(input.gymId, await sha256(clientToken), now, now, license.id, await sha256(input.activationCode)).run();
    if (activated.meta?.changes !== 1) return fail('ACTIVATION_CODE_INVALID', 'Activation code is invalid or has already been used.', 403);
    const current = { ...license, activated_gym_id: input.gymId };
    const lease = await issueLease(env, current, input.gymId);
    await audit(env, license.id, 'activated', {});
    return json({ ok: true, licenseId: license.id, gymId: input.gymId, clientToken, lease });
  }

  if (request.method === 'POST' && url.pathname === '/api/client/heartbeat') {
    const licenseId = request.headers.get('x-gym-license-id') ?? '';
    const gymId = request.headers.get('x-gym-id') ?? '';
    const clientToken = request.headers.get('authorization')?.replace(/^Bearer\s+/iu, '') ?? '';
    if (!validId(licenseId) || !validId(gymId) || clientToken.length < 32 || clientToken.length > 100) {
      return fail('INVALID_CLIENT_AUTH', 'License client credentials are invalid.', 401);
    }
    let input;
    try { input = await readJson(request); } catch (error) {
      return fail(error.message, error.message === 'REQUEST_TOO_LARGE' ? 'Request body is too large.' : 'Invalid JSON request.');
    }
    const metrics = safeMetrics(input.metrics);
    if (metrics === undefined) return fail('INVALID_METRICS', 'Only non-negative aggregate count metrics are accepted.');
    const license = await env.DB.prepare('SELECT * FROM licenses WHERE id = ? AND activated_gym_id = ?').bind(licenseId, gymId).first();
    if (!license || !license.client_token_hash || !constantTimeEqual(await sha256(clientToken), license.client_token_hash)) {
      return fail('INVALID_CLIENT_AUTH', 'License client credentials are invalid.', 401);
    }
    if (license.status !== 'active') return fail('LICENSE_INACTIVE', 'This license has been suspended or revoked.', 403);
    if (license.license_type === 'monthly' && Date.parse(license.subscription_ends_at) <= Date.now()) {
      return fail('SUBSCRIPTION_EXPIRED', 'Subscription has expired. Renew it in the control panel.', 403);
    }
    const now = new Date().toISOString();
    await env.DB.prepare('UPDATE licenses SET last_seen_at = ?, updated_at = ? WHERE id = ?').bind(now, now, licenseId).run();
    if (metrics) {
      await env.DB.prepare(`
        INSERT INTO license_metrics (license_id, members_total, members_active, attendance_today, subscriptions_active, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(license_id) DO UPDATE SET
          members_total = excluded.members_total,
          members_active = excluded.members_active,
          attendance_today = excluded.attendance_today,
          subscriptions_active = excluded.subscriptions_active,
          updated_at = excluded.updated_at
      `).bind(licenseId, metrics.membersTotal, metrics.membersActive, metrics.attendanceToday, metrics.subscriptionsActive, now).run();
    }
    return json({ ok: true, serverTime: now, lease: await issueLease(env, license, gymId) });
  }

  return fail('NOT_FOUND', 'Client API route not found.', 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/client/') && request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'authorization, content-type, x-gym-id, x-gym-license-id',
        'access-control-max-age': '86400',
      } });
    }
    if (url.pathname === '/healthz') return json({ ok: true, service: 'hero-gym-control' });
    if (url.pathname === '/api/license/public-key' && request.method === 'GET') {
      if (!env.LICENSE_PUBLIC_JWK) return fail('LICENSE_KEY_NOT_CONFIGURED', 'License verification key is not configured.', 503);
      try { return json({ ok: true, publicKey: JSON.parse(env.LICENSE_PUBLIC_JWK) }); }
      catch { return fail('LICENSE_KEY_INVALID', 'License verification key is invalid.', 503); }
    }
    if (url.pathname.startsWith('/api/admin/')) {
      try { return await handleAdmin(request, env, url); }
      catch { return fail('CONTROL_SERVICE_ERROR', 'Control service could not complete the request.', 500); }
    }
    if (url.pathname.startsWith('/api/client/')) {
      let response;
      try { response = await handleClient(request, env, url); }
      catch (error) {
        if (error instanceof Error && error.message === 'LICENSE_SIGNING_NOT_CONFIGURED') {
          response = fail('LICENSE_SIGNING_NOT_CONFIGURED', 'License signing is not configured yet.', 503);
        } else if (error instanceof Error && error.message === 'SUBSCRIPTION_EXPIRED') {
          response = fail('SUBSCRIPTION_EXPIRED', 'Subscription has expired. Renew it in the control panel.', 403);
        } else {
          response = fail('CONTROL_SERVICE_ERROR', 'License service could not complete the request.', 500);
        }
      }
      const headers = new Headers(response.headers);
      headers.set('access-control-allow-origin', '*');
      headers.set('access-control-allow-methods', 'POST, OPTIONS');
      headers.set('access-control-allow-headers', 'authorization, content-type, x-gym-id, x-gym-license-id');
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return fail('NOT_FOUND', 'Route not found.', 404);
  },
};
