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
  const authorization = request.headers.get('authorization')?.replace(/^Bearer\s+/iu, '') ?? '';
  const supplied = authorization || request.headers.get('x-hg-admin-token') || '';
  return typeof expected === 'string' && expected.length >= 32 && constantTimeEqual(supplied, expected);
}

function normalizeGymName(value) {
  return value.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/gu, '').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('ar');
}

function fromBase64Url(value) {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function adminSessionSignature(secret, usage) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

async function hasAdminSession(request, env) {
  if (typeof env.ADMIN_API_TOKEN !== 'string' || env.ADMIN_API_TOKEN.length < 32) return false;
  const cookies = request.headers.get('cookie') ?? '';
  const sessionValues = cookies.split(';').map((part) => part.trim())
    .filter((part) => part.startsWith('hg_admin_session='))
    .map((part) => part.slice('hg_admin_session='.length));
  // Preview deployments may drop cookies. Accept only a signed, expiring session credential here, never the admin token itself.
  for (const header of ['x-hg-admin-session', 'x-hg-admin-token']) {
    const value = request.headers.get(header);
    if (value) sessionValues.push(value);
  }
  if (sessionValues.length === 0) return false;
  const key = await adminSessionSignature(env.ADMIN_API_TOKEN, 'verify');
  for (const value of sessionValues) {
    const separator = value.lastIndexOf('.');
    if (separator <= 0) continue;
    try {
      const payload = value.slice(0, separator);
      const signature = fromBase64Url(value.slice(separator + 1));
      const payloadBytes = fromBase64Url(payload);
      const session = JSON.parse(new TextDecoder().decode(payloadBytes));
      if (!Number.isSafeInteger(session.expiresAt) || session.expiresAt <= Date.now()) continue;
      if (await crypto.subtle.verify('HMAC', key, signature, encoder.encode(payload))) return true;
    } catch {
      // Ignore malformed/stale cookies and allow a valid partitioned cookie with the same name.
    }
  }
  return false;
}

async function createAdminSession(request, env) {
  let input;
  try { input = await readJson(request); } catch {
    return fail('INVALID_LOGIN', 'أدخل رمز الإدارة بشكل صحيح.');
  }
  const expected = env.ADMIN_API_TOKEN;
  if (typeof expected !== 'string' || expected.length < 32 || typeof input.token !== 'string' || !constantTimeEqual(input.token, expected)) {
    return fail('ADMIN_AUTH_REQUIRED', 'رمز الإدارة غير صحيح.', 401);
  }
  const remember = input.remember === true;
  const maxAge = remember ? 30 * 24 * 60 * 60 : 12 * 60 * 60;
  const payload = base64Url(encoder.encode(JSON.stringify({ expiresAt: Date.now() + maxAge * 1000, nonce: randomToken(16) })));
  const key = await adminSessionSignature(expected, 'sign');
  const signature = base64Url(await crypto.subtle.sign('HMAC', key, encoder.encode(payload)));
  // The preview server may rewrite or omit Origin; the UI opts in only when running on Arena's preview hostname.
  // The master token has already been verified, and only this expiring signed session is returned (never the token).
  const previewSession = input.previewFallback === true ? `${payload}.${signature}` : undefined;
  const response = json({ ok: true, remember, ...(previewSession ? { previewSession } : {}) });
  // Remove the old unpartitioned Strict cookie and set a partitioned cookie for embedded preview origins.
  response.headers.append('set-cookie', 'hg_admin_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');
  response.headers.append('set-cookie', `hg_admin_session=${payload}.${signature}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/${remember ? `; Max-Age=${maxAge}` : ''}`);
  return response;
}

function clearAdminSession() {
  const response = json({ ok: true });
  response.headers.append('set-cookie', 'hg_admin_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');
  response.headers.append('set-cookie', 'hg_admin_session=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0');
  return response;
}

async function isAdminAuthorized(request, env) {
  return await requireAdmin(request, env) || await hasAdminSession(request, env);
}

async function audit(env, licenseId, action, detail = {}) {
  await env.DB.prepare(
    'INSERT INTO license_audit (id, license_id, action, detail_json, created_at) VALUES (?, ?, ?, ?, ?)',
  ).bind(crypto.randomUUID(), licenseId, action, JSON.stringify(detail), new Date().toISOString()).run();
}

async function ensureControlAuditSchema(db) {
  // Keep destructive admin actions resilient when an older deployment missed migration 0003.
  // This idempotent table definition matches migrations/0003_control_audit.sql.
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS control_audit (
      id TEXT PRIMARY KEY NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('license_deleted', 'licenses_bulk_deleted')),
      detail_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    )
  `).run();
}

async function notifyLicenseHub(env, licenseId, event) {
  if (!env.LICENSE_HUB) return;
  try {
    const id = env.LICENSE_HUB.idFromName(licenseId);
    const hub = env.LICENSE_HUB.get(id);
    await hub.fetch('https://license-status-hub.internal/notify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(event),
    });
  } catch {
    // The desktop's authenticated status poll remains a fallback if push delivery is unavailable.
  }
}

function publicLicense(row, metrics = null) {
  return {
    id: row.id,
    gymName: row.gym_name,
    licenseType: row.license_type,
    status: row.status,
    subscriptionEndsAt: row.subscription_ends_at,
    activated: Boolean(row.activated_gym_id),
    everActivated: Boolean(row.first_activated_at || row.activated_gym_id),
    firstActivatedAt: row.first_activated_at ?? null,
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
  if (url.pathname === '/api/admin/session') {
    if (request.method === 'POST') return createAdminSession(request, env);
    if (request.method === 'DELETE') return clearAdminSession();
    if (request.method === 'GET') {
      return await hasAdminSession(request, env)
        ? json({ ok: true })
        : fail('ADMIN_AUTH_REQUIRED', 'Control-panel session is not active.', 401);
    }
  }
  if (!await isAdminAuthorized(request, env)) return fail('ADMIN_AUTH_REQUIRED', 'Control-panel authentication failed.', 401);

  if (request.method === 'GET' && url.pathname === '/api/admin/licenses') {
    const result = await env.DB.prepare(`
      SELECT l.*, m.members_total, m.members_active, m.attendance_today, m.subscriptions_active, m.updated_at AS metrics_updated_at
      FROM licenses l LEFT JOIN license_metrics m ON m.license_id = l.id
      ORDER BY l.created_at DESC LIMIT 500
    `).all();
    const licenses = (result.results ?? []).map((row) => publicLicense(row, row.metrics_updated_at ? {
      members_total: row.members_total,
      members_active: row.members_active,
      attendance_today: row.attendance_today,
      subscriptions_active: row.subscriptions_active,
      updated_at: row.metrics_updated_at,
    } : null));
    const nameCounts = new Map();
    for (const license of licenses) {
      const key = normalizeGymName(license.gymName);
      nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
    }
    return json({ ok: true, licenses: licenses.map((license) => ({
      ...license,
      duplicateNameCount: nameCounts.get(normalizeGymName(license.gymName)) ?? 1,
    })) });
  }

  if (request.method === 'POST' && url.pathname === '/api/admin/licenses') {
    let input;
    try { input = await readJson(request); } catch (error) {
      return fail(error.message, error.message === 'REQUEST_TOO_LARGE' ? 'Request body is too large.' : 'Invalid JSON request.');
    }
    const gymName = typeof input.gymName === 'string' ? input.gymName.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/gu, '').trim().replace(/\s+/gu, ' ') : '';
    const gymNameKey = gymName ? normalizeGymName(gymName) : '';
    const licenseType = input.licenseType;
    if (gymName.length < 2 || gymName.length > 120) return fail('INVALID_GYM_NAME', 'اكتب اسم جيم صحيحًا من حرفين إلى 120 حرفًا.');
    if (!['lifetime', 'monthly'].includes(licenseType)) return fail('INVALID_LICENSE_TYPE', 'اختر ترخيصًا دائمًا أو اشتراكًا شهريًا.');
    const knownNames = await env.DB.prepare('SELECT gym_name FROM licenses').all();
    if ((knownNames.results ?? []).some((row) => normalizeGymName(row.gym_name) === gymNameKey)) {
      return fail('DUPLICATE_GYM_NAME', 'اسم الجيم مسجّل بالفعل؛ اختر اسمًا جديدًا وفريدًا.', 409);
    }
    const subscriptionEndsAt = licenseType === 'monthly' ? dateIso(input.subscriptionEndsAt) : null;
    if (licenseType === 'monthly' && (!subscriptionEndsAt || Date.parse(subscriptionEndsAt) <= Date.now())) {
      return fail('INVALID_EXPIRY', 'يحتاج الاشتراك الشهري إلى تاريخ انتهاء مستقبلي.');
    }
    const id = crypto.randomUUID();
    const activationCode = randomToken(24);
    const now = new Date().toISOString();
    try {
      await env.DB.prepare(`
        INSERT INTO licenses (id, gym_name, gym_name_key, license_type, status, subscription_ends_at, activation_code_hash, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)
      `).bind(id, gymName, gymNameKey, licenseType, subscriptionEndsAt, await sha256(activationCode), now, now).run();
    } catch (error) {
      if (error instanceof Error && /UNIQUE constraint failed: licenses\.gym_name_key/iu.test(error.message)) {
        return fail('DUPLICATE_GYM_NAME', 'اسم الجيم مسجّل بالفعل؛ اختر اسمًا جديدًا وفريدًا.', 409);
      }
      throw error;
    }
    await audit(env, id, 'created', { licenseType, subscriptionEndsAt });
    const row = await env.DB.prepare('SELECT * FROM licenses WHERE id = ?').bind(id).first();
    return json({ ok: true, license: publicLicense(row), activationCode }, 201);
  }

  if (request.method === 'DELETE' && url.pathname === '/api/admin/licenses') {
    let input;
    try { input = await readJson(request); } catch {
      return fail('INVALID_DELETE_CONFIRMATION', 'تأكيد الحذف غير صالح.');
    }
    if (input.confirmation !== 'حذف الكل') {
      return fail('DELETE_CONFIRMATION_REQUIRED', 'اكتب «حذف الكل» للتأكيد. لم يتم حذف أي بيانات.');
    }
    await ensureControlAuditSchema(env.DB);
    const counts = await env.DB.prepare(`
      SELECT COUNT(*) AS total,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
        SUM(CASE WHEN activated_gym_id IS NOT NULL THEN 1 ELSE 0 END) AS connected
      FROM licenses
    `).first();
    const total = Number(counts?.total ?? 0);
    if (!total) return json({ ok: true, deleted: 0 });
    const connected = await env.DB.prepare('SELECT id FROM licenses WHERE activated_gym_id IS NOT NULL').all();
    const detail = JSON.stringify({ total, active: Number(counts.active ?? 0), activated: Number(counts.connected ?? 0) });
    await env.DB.batch([
      env.DB.prepare('INSERT INTO control_audit (id, action, detail_json, created_at) VALUES (?, ?, ?, ?)')
        .bind(crypto.randomUUID(), 'licenses_bulk_deleted', detail, new Date().toISOString()),
      env.DB.prepare('DELETE FROM licenses'),
    ]);
    await Promise.all((connected.results ?? []).map((license) => notifyLicenseHub(env, license.id, { type: 'blocked' })));
    return json({ ok: true, deleted: total, warning: 'قد تستمر الأجهزة غير المتصلة حتى انتهاء الترخيص المحلي (72 ساعة).' });
  }

  const deleteMatch = url.pathname.match(/^\/api\/admin\/licenses\/([0-9a-f-]{36})$/iu);
  if (request.method === 'DELETE' && deleteMatch) {
    let input;
    try { input = await readJson(request); } catch {
      return fail('INVALID_DELETE_CONFIRMATION', 'تأكيد الحذف غير صالح.');
    }
    const id = deleteMatch[1];
    const license = await env.DB.prepare('SELECT id, gym_name, status, activated_gym_id, first_activated_at FROM licenses WHERE id = ?').bind(id).first();
    if (!license) return fail('LICENSE_NOT_FOUND', 'الترخيص غير موجود.', 404);
    if (input.confirmation !== license.gym_name) return fail('DELETE_CONFIRMATION_REQUIRED', 'اكتب اسم الجيم كما يظهر للتأكيد. لم يتم حذف أي بيانات.');
    await ensureControlAuditSchema(env.DB);
    const detail = JSON.stringify({ licenseId: id, status: license.status, activated: Boolean(license.activated_gym_id), everActivated: Boolean(license.first_activated_at) });
    await env.DB.batch([
      env.DB.prepare('INSERT INTO control_audit (id, action, detail_json, created_at) VALUES (?, ?, ?, ?)')
        .bind(crypto.randomUUID(), 'license_deleted', detail, new Date().toISOString()),
      env.DB.prepare('DELETE FROM licenses WHERE id = ?').bind(id),
    ]);
    if (license.activated_gym_id) await notifyLicenseHub(env, id, { type: 'blocked' });
    return json({ ok: true, deleted: 1, warning: license.activated_gym_id ? 'قد يستمر الجهاز غير المتصل حتى انتهاء الترخيص المحلي (72 ساعة).' : null });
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
      await notifyLicenseHub(env, id, { type: 'activation-required' });
      const updated = await env.DB.prepare('SELECT * FROM licenses WHERE id = ?').bind(id).first();
      return json({ ok: true, license: publicLicense(updated), activationCode });
    } else {
      return fail('INVALID_LICENSE_ACTION', 'That action is not allowed for the license state.', 409);
    }
    await audit(env, id, action, detail);
    if (action === 'suspended' || action === 'revoked') await notifyLicenseHub(env, id, { type: 'blocked' });
    else if (action === 'reactivated' || action === 'renewed') await notifyLicenseHub(env, id, { type: 'active' });
    const updated = await env.DB.prepare('SELECT * FROM licenses WHERE id = ?').bind(id).first();
    return json({ ok: true, license: publicLicense(updated) });
  }

  return fail('NOT_FOUND', 'Control API route not found.', 404);
}

async function handleClient(request, env, url) {
  if (request.method === 'GET' && url.pathname === '/api/client/live') {
    if (!env.LICENSE_HUB) return fail('LIVE_STATUS_UNAVAILABLE', 'Live license status is not configured.', 503);
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return fail('WEBSOCKET_REQUIRED', 'A WebSocket connection is required.', 426);
    const licenseId = url.searchParams.get('licenseId') ?? '';
    const gymId = url.searchParams.get('gymId') ?? '';
    if (!validId(licenseId) || !validId(gymId)) return fail('INVALID_CLIENT_AUTH', 'License client credentials are invalid.', 401);
    const hubId = env.LICENSE_HUB.idFromName(licenseId);
    return env.LICENSE_HUB.get(hubId).fetch(request);
  }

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
      UPDATE licenses SET activation_code_hash = NULL, activated_gym_id = ?, client_token_hash = ?, last_seen_at = ?, updated_at = ?,
        first_activated_at = COALESCE(first_activated_at, ?)
      WHERE id = ? AND activation_code_hash = ? AND activated_gym_id IS NULL
    `).bind(input.gymId, await sha256(clientToken), now, now, now, license.id, await sha256(input.activationCode)).run();
    if (activated.meta?.changes !== 1) return fail('ACTIVATION_CODE_INVALID', 'Activation code is invalid or has already been used.', 403);
    const current = { ...license, activated_gym_id: input.gymId };
    const lease = await issueLease(env, current, input.gymId);
    await audit(env, license.id, 'activated', {});
    return json({ ok: true, licenseId: license.id, gymId: input.gymId, clientToken, lease });
  }

  if (request.method === 'POST' && url.pathname === '/api/client/status') {
    const licenseId = request.headers.get('x-gym-license-id') ?? '';
    const gymId = request.headers.get('x-gym-id') ?? '';
    const clientToken = request.headers.get('authorization')?.replace(/^Bearer\s+/iu, '') ?? '';
    if (!validId(licenseId) || !validId(gymId) || clientToken.length < 32 || clientToken.length > 100) {
      return fail('INVALID_CLIENT_AUTH', 'License client credentials are invalid.', 401);
    }
    const license = await env.DB.prepare('SELECT id, activated_gym_id, client_token_hash, status, license_type, subscription_ends_at FROM licenses WHERE id = ?').bind(licenseId).first();
    if (!license) return fail('INVALID_CLIENT_AUTH', 'License client credentials are invalid.', 401);
    if (!license.activated_gym_id || license.activated_gym_id !== gymId || !license.client_token_hash) {
      return fail('ACTIVATION_REQUIRED', 'This license needs activation on this device.', 403);
    }
    if (!constantTimeEqual(await sha256(clientToken), license.client_token_hash)) {
      return fail('INVALID_CLIENT_AUTH', 'License client credentials are invalid.', 401);
    }
    if (license.status !== 'active') return fail('LICENSE_INACTIVE', 'This license has been suspended or revoked.', 403);
    if (license.license_type === 'monthly' && Date.parse(license.subscription_ends_at) <= Date.now()) {
      return fail('SUBSCRIPTION_EXPIRED', 'Subscription has expired. Contact the software provider to renew.', 403);
    }
    return json({ ok: true, status: 'active', serverTime: new Date().toISOString() });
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

let DurableObjectBase = class {};
try {
  const workersModule = await import('cloudflare:workers');
  if (workersModule.DurableObject) DurableObjectBase = workersModule.DurableObject;
} catch {
  // Node's Worker unit tests do not provide Cloudflare's module; Wrangler resolves it in Workers runtime.
}

export class LicenseStatusHub extends DurableObjectBase {
  constructor(state, env) {
    super(state, env);
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/notify') {
      let event;
      try { event = await request.json(); } catch { return fail('INVALID_LIVE_EVENT', 'Invalid license status event.'); }
      if (!event || !['active', 'blocked', 'subscription-expired', 'activation-required'].includes(event.type)) {
        return fail('INVALID_LIVE_EVENT', 'Invalid license status event.');
      }
      let sent = 0;
      for (const socket of this.state.getWebSockets()) {
        try {
          const attachment = socket.deserializeAttachment();
          if (!attachment?.authenticated) continue;
          socket.send(JSON.stringify({ type: event.type }));
          sent += 1;
        } catch {
          try { socket.close(1011, 'Status delivery failed'); } catch { /* Socket is already closed. */ }
        }
      }
      return json({ ok: true, delivered: sent });
    }

    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket upgrade required.', { status: 426 });
    }
    const licenseId = url.searchParams.get('licenseId') ?? '';
    const gymId = url.searchParams.get('gymId') ?? '';
    if (!validId(licenseId) || !validId(gymId)) return new Response('Invalid client identity.', { status: 400 });
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ licenseId, gymId, authenticated: false });
    server.send(JSON.stringify({ type: 'authenticate' }));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket, message) {
    const attachment = socket.deserializeAttachment();
    if (attachment?.authenticated) return;
    let input;
    try {
      const text = typeof message === 'string' ? message : new TextDecoder().decode(message);
      if (text.length > 1024) throw new Error('too large');
      input = JSON.parse(text);
    } catch {
      socket.close(1008, 'Invalid authentication message');
      return;
    }
    if (input?.type !== 'auth' || typeof input.token !== 'string' || input.token.length < 32 || input.token.length > 100) {
      socket.close(1008, 'Invalid client credentials');
      return;
    }
    try {
      const license = await this.env.DB.prepare(
        'SELECT id, activated_gym_id, client_token_hash, status, license_type, subscription_ends_at FROM licenses WHERE id = ?',
      ).bind(attachment.licenseId).first();
      if (license && (!license.activated_gym_id || license.activated_gym_id !== attachment.gymId || !license.client_token_hash)) {
        socket.send(JSON.stringify({ type: 'activation-required' }));
        socket.close(1008, 'Activation required');
        return;
      }
      if (!license || !constantTimeEqual(await sha256(input.token), license.client_token_hash)) {
        socket.send(JSON.stringify({ type: 'blocked' }));
        socket.close(1008, 'Invalid client credentials');
        return;
      }
      if (license.status !== 'active') {
        socket.send(JSON.stringify({ type: 'blocked' }));
        socket.close(1008, 'License inactive');
        return;
      }
      if (license.license_type === 'monthly' && Date.parse(license.subscription_ends_at) <= Date.now()) {
        socket.send(JSON.stringify({ type: 'subscription-expired' }));
        socket.close(1008, 'Subscription expired');
        return;
      }
      socket.serializeAttachment({ ...attachment, authenticated: true });
      socket.send(JSON.stringify({ type: 'active' }));
    } catch {
      socket.close(1011, 'License verification unavailable');
    }
  }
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
    if (url.pathname === '/api/client/live') {
      try { return await handleClient(request, env, url); }
      catch { return fail('LIVE_STATUS_UNAVAILABLE', 'Live license status is not available.', 503); }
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
