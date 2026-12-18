import { isValidPasswordHash, jsonResponse, verifyAdminSession } from './_auth.js';

const UPLOAD_PATH_RE = /^cdn\/shop\/products\/custom\/[a-z0-9][a-z0-9._-]{0,120}\.(?:webp|jpg|jpeg|png|gif)$/i;
const DELETE_PATH_RE = /^(?:cdn\/shop\/products\/custom\/[a-z0-9][a-z0-9._-]{0,120}\.(?:webp|jpg|jpeg|png|gif)|products\/[a-z0-9_-]+\.html)$/i;
const MAX_UPLOADS_PER_COMMIT = 15;
const MAX_DELETES_PER_COMMIT = 25;

async function ghRequest(repo, path, token, options = {}) {
  const url = `https://api.github.com/repos/${repo}${path}`;
  const resp = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'InfinityStudio-Pages-Admin',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });
  const text = await resp.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  if (!resp.ok) {
    const msg = (json && json.message) ? json.message : (text || `GitHub API error ${resp.status}`);
    const err = new Error(`GitHub API ${resp.status}: ${msg}`);
    err.status = resp.status;
    throw err;
  }
  return json;
}

export async function onRequestPost(context) {
  const { request, env } = context;

  const auth = await verifyAdminSession(request, env);
  if (!auth.ok) {
    return jsonResponse({ ok: false, error: auth.error }, auth.status);
  }

  const token = String(env.GITHUB_TOKEN || '').trim();
  const repo = String(env.GITHUB_REPO || 'aaravmayo/infinitystudio').trim();
  const branch = String(env.GITHUB_BRANCH || 'main').trim();

  if (!token) {
    return jsonResponse({ ok: false, error: 'Server misconfigured: GITHUB_TOKEN environment variable is missing.' }, 500);
  }
  if (!/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(repo)) {
    return jsonResponse({ ok: false, error: 'Invalid GITHUB_REPO format.' }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON request body.' }, 400);
  }

  const { catalog, config, uploads = [], deletes = [], message } = body || {};
  if (!catalog || !Array.isArray(catalog.products) || !Array.isArray(catalog.collections)) {
    return jsonResponse({ ok: false, error: 'Invalid catalog payload.' }, 400);
  }
  if (!config || typeof config !== 'object') {
    return jsonResponse({ ok: false, error: 'Invalid config payload.' }, 400);
  }
  if (!Array.isArray(uploads) || uploads.length > MAX_UPLOADS_PER_COMMIT) {
    return jsonResponse({ ok: false, error: `Uploads must be an array of at most ${MAX_UPLOADS_PER_COMMIT} files per publish.` }, 400);
  }
  if (!Array.isArray(deletes) || deletes.length > MAX_DELETES_PER_COMMIT) {
    return jsonResponse({ ok: false, error: `Deletes must be an array of at most ${MAX_DELETES_PER_COMMIT} paths.` }, 400);
  }

  for (const u of uploads) {
    if (!u || typeof u.path !== 'string' || !UPLOAD_PATH_RE.test(u.path) || u.path.includes('..')) {
      return jsonResponse({ ok: false, error: `Invalid upload path: ${u && u.path}` }, 400);
    }
    if (typeof u.base64 !== 'string' || !u.base64.length) {
      return jsonResponse({ ok: false, error: `Missing base64 content for ${u.path}` }, 400);
    }
  }
  for (const d of deletes) {
    if (typeof d !== 'string' || !DELETE_PATH_RE.test(d) || d.includes('..')) {
      return jsonResponse({ ok: false, error: `Invalid delete path: ${d}` }, 400);
    }
  }

  // Keep only salted PBKDF2 passwordHash in site-config.json; never persist plaintext passcode
  const cleanAdmin = { authMode: 'password-hash' };
  if (isValidPasswordHash(config?.admin?.passwordHash)) {
    cleanAdmin.passwordHash = {
      alg: 'PBKDF2-SHA256',
      iterations: Number(config.admin.passwordHash.iterations),
      salt: String(config.admin.passwordHash.salt),
      hash: String(config.admin.passwordHash.hash)
    };
  }
  const cleanConfig = { ...config, admin: cleanAdmin };

  const rev = catalog.rev || String(Date.now());
  const cleanCatalog = {
    ...catalog,
    rev,
    hasPublishedEdits: true,
    publishedAt: new Date().toISOString()
  };

  try {
    const refData = await ghRequest(repo, `/git/ref/heads/${encodeURIComponent(branch)}`, token);
    const headSha = refData.object.sha;

    const headCommit = await ghRequest(repo, `/git/commits/${headSha}`, token);
    const baseTreeSha = headCommit.tree.sha;

    const blobSpecs = [
      ...uploads.map((u) => ({ path: u.path, content: u.base64, encoding: 'base64' })),
      { path: 'data/catalog.json', content: JSON.stringify(cleanCatalog), encoding: 'utf-8' },
      { path: 'data/site-config.json', content: JSON.stringify(cleanConfig, null, 2), encoding: 'utf-8' }
    ];

    const createdBlobs = await Promise.all(
      blobSpecs.map(async (spec) => {
        const blob = await ghRequest(repo, `/git/blobs`, token, {
          method: 'POST',
          body: JSON.stringify({ content: spec.content, encoding: spec.encoding })
        });
        return { path: spec.path, mode: '100644', type: 'blob', sha: blob.sha };
      })
    );

    const deleteEntries = deletes.map((delPath) => ({
      path: delPath,
      mode: '100644',
      type: 'blob',
      sha: null
    }));

    const treeResp = await ghRequest(repo, `/git/trees`, token, {
      method: 'POST',
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: [...createdBlobs, ...deleteEntries]
      })
    });

    const commitMsg = (typeof message === 'string' && message.trim())
      ? message.trim().slice(0, 140)
      : 'Studio Admin: publish showcase updates';

    const commitResp = await ghRequest(repo, `/git/commits`, token, {
      method: 'POST',
      body: JSON.stringify({
        message: commitMsg,
        tree: treeResp.sha,
        parents: [headSha],
        author: {
          name: 'Infinity Studio Admin',
          email: cleanConfig?.contact?.email || 'reji@infinitystudio.live',
          date: new Date().toISOString()
        }
      })
    });

    await ghRequest(repo, `/git/refs/heads/${encodeURIComponent(branch)}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ sha: commitResp.sha, force: false })
    });

    return jsonResponse({
      ok: true,
      commitSha: commitResp.sha,
      commitUrl: `https://github.com/${repo}/commit/${commitResp.sha}`,
      rev,
      publishedAt: cleanCatalog.publishedAt
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || 'Failed to publish to GitHub.' }, err.status || 502);
  }
}
