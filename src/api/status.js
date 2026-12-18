import { jsonResponse, verifyAdminSession } from './_auth.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const hasGithubToken = Boolean(env.GITHUB_TOKEN && String(env.GITHUB_TOKEN).trim());
  const session = await verifyAdminSession(request, env);

  if (!session.ok) {
    if (session.status === 500) {
      return jsonResponse({ ok: false, authenticated: false, configured: hasGithubToken, error: session.error }, 500);
    }
    return jsonResponse({ ok: true, authenticated: false, configured: hasGithubToken, authMode: 'password-hash' }, 200);
  }

  const repo = String(env.GITHUB_REPO || 'aaravmayo/infinitystudio').trim();
  const branch = String(env.GITHUB_BRANCH || 'main').trim();

  return jsonResponse({
    ok: true,
    authenticated: true,
    configured: hasGithubToken,
    authMode: session.mode,
    subject: session.subject,
    repo,
    branch
  });
}
