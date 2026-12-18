const COOKIE_NAME = 'infinity_admin_session';
const SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7 days

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  const clean = String(hex || '').trim();
  if (!clean || clean.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function base64UrlEncode(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function verifyPbkdf2Password(password, hashObj) {
  if (!password || !hashObj || hashObj.alg !== 'PBKDF2-SHA256') return false;
  const iterations = Number(hashObj.iterations) || 100000;
  const saltBytes = fromHex(hashObj.salt);
  const expectedBytes = fromHex(hashObj.hash);
  if (!saltBytes.length || !expectedBytes.length) return false;

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    keyMaterial,
    expectedBytes.length * 8
  );
  return constantTimeEqual(new Uint8Array(derived), expectedBytes);
}

async function getSigningKey(env) {
  const secret = String(env.SESSION_SECRET || env.GITHUB_TOKEN || '').trim();
  if (!secret) return null;
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('infinity-session:' + secret));
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function createSessionToken(env, subject = 'studio-admin') {
  const key = await getSigningKey(env);
  if (!key) throw new Error('Server misconfigured: GITHUB_TOKEN or SESSION_SECRET is required.');
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  const payloadBytes = new TextEncoder().encode(JSON.stringify({ sub: subject, exp }));
  const payloadB64 = base64UrlEncode(payloadBytes);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  return `${payloadB64}.${base64UrlEncode(new Uint8Array(sig))}`;
}

export function buildSessionCookie(request, token, clear = false) {
  const isHttps = new URL(request.url).protocol === 'https:';
  const attrs = [
    `${COOKIE_NAME}=${clear ? '' : encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    clear ? 'Max-Age=0' : `Max-Age=${SESSION_TTL_SEC}`
  ];
  if (isHttps) attrs.push('Secure');
  return attrs.join('; ');
}

function readCookie(request, name) {
  const cookie = request.headers.get('Cookie') || '';
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]).trim() : '';
}

export async function verifyAdminSession(request, env) {
  if (env.LOCAL_DEV_BYPASS === '1') {
    return { ok: true, subject: 'local-dev', mode: 'local-bypass' };
  }

  const key = await getSigningKey(env);
  if (!key) {
    return {
      ok: false,
      status: 500,
      error: 'Server misconfigured: GITHUB_TOKEN environment variable is required.'
    };
  }

  const token = readCookie(request, COOKIE_NAME);
  if (!token) {
    return { ok: false, status: 401, error: 'Authentication required. Please sign in.' };
  }

  const dot = token.indexOf('.');
  if (dot <= 0) {
    return { ok: false, status: 401, error: 'Invalid session token.' };
  }

  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  let validSig = false;
  try {
    const sigBytes = base64UrlDecode(sigB64);
    validSig = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(payloadB64));
  } catch {
    validSig = false;
  }
  if (!validSig) {
    return { ok: false, status: 401, error: 'Invalid session signature.' };
  }

  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64)));
  } catch {
    return { ok: false, status: 401, error: 'Malformed session payload.' };
  }

  if (!payload || typeof payload.exp !== 'number' || payload.exp <= Math.floor(Date.now() / 1000)) {
    return { ok: false, status: 401, error: 'Session expired. Please sign in again.' };
  }

  return { ok: true, subject: payload.sub || 'studio-admin', mode: 'password-session' };
}

export function isValidPasswordHash(obj) {
  return Boolean(
    obj &&
    typeof obj === 'object' &&
    obj.alg === 'PBKDF2-SHA256' &&
    Number(obj.iterations) >= 10000 &&
    /^[0-9a-f]{16,128}$/i.test(String(obj.salt || '')) &&
    /^[0-9a-f]{32,256}$/i.test(String(obj.hash || ''))
  );
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders
    }
  });
}

export { toHex };
