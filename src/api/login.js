import {
  buildSessionCookie,
  constantTimeEqual,
  createSessionToken,
  jsonResponse,
  verifyPbkdf2Password
} from './_auth.js';

async function loadSiteConfig(request, env) {
  const url = new URL('/data/site-config.json', request.url);
  if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
    const resp = await env.ASSETS.fetch(new Request(url.toString(), { method: 'GET' }));
    if (resp.ok) return resp.json();
  }
  const resp = await fetch(url.toString());
  if (!resp.ok) throw new Error('Unable to load site-config.json');
  return resp.json();
}

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!String(env.SESSION_SECRET || env.GITHUB_TOKEN || '').trim()) {
    return jsonResponse({ ok: false, error: 'Server misconfigured: GITHUB_TOKEN environment variable is missing.' }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid request body.' }, 400);
  }

  const password = typeof body?.password === 'string' ? body.password : '';
  if (!password) {
    return jsonResponse({ ok: false, error: 'Password is required.' }, 400);
  }

  let authenticated = false;

  // Optional Cloudflare env override if set
  const envPass = String(env.ADMIN_PASSCODE || '').trim();
  if (envPass) {
    const enc = new TextEncoder();
    authenticated = constantTimeEqual(enc.encode(password), enc.encode(envPass));
  } else {
    try {
      const cfg = await loadSiteConfig(request, env);
      const hashObj = cfg?.admin?.passwordHash;
      if (!hashObj) {
        return jsonResponse({ ok: false, error: 'No encrypted admin password hash found in site-config.json.' }, 500);
      }
      authenticated = await verifyPbkdf2Password(password, hashObj);
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message || 'Authentication check failed.' }, 500);
    }
  }

  if (!authenticated) {
    await new Promise((r) => setTimeout(r, 350));
    return jsonResponse({ ok: false, error: 'Incorrect password.' }, 401);
  }

  const token = await createSessionToken(env, 'studio-admin');
  return jsonResponse(
    { ok: true, authenticated: true },
    200,
    { 'Set-Cookie': buildSessionCookie(request, token, false) }
  );
}
