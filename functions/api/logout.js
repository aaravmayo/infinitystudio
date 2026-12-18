import { buildSessionCookie, jsonResponse } from './_auth.js';

export async function onRequestPost(context) {
  const { request } = context;
  return jsonResponse(
    { ok: true, authenticated: false },
    200,
    { 'Set-Cookie': buildSessionCookie(request, '', true) }
  );
}
