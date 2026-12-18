import { onRequestPost as loginPost } from './api/login.js';
import { onRequestPost as logoutPost } from './api/logout.js';
import { onRequestGet as statusGet } from './api/status.js';
import { onRequestPost as publishPost } from './api/publish.js';
import { jsonResponse } from './api/_auth.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    if (path === '/api/login') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
      return loginPost({ request, env });
    }
    if (path === '/api/logout') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
      return logoutPost({ request, env });
    }
    if (path === '/api/status') {
      if (method !== 'GET') return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
      return statusGet({ request, env });
    }
    if (path === '/api/publish') {
      if (method !== 'POST') return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
      return publishPost({ request, env });
    }

    if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  }
};
