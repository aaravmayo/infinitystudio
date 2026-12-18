(function () {
  'use strict';

  var STORAGE_CONFIG_KEY = 'infinity_admin_config_v1';
  var STORAGE_CATALOG_FLAG = 'infinity_admin_has_catalog_v1';
  var STORAGE_DELETES_KEY = 'infinity_admin_deletes_v1';
  var SESSION_LOCAL_UNLOCK = 'infinity_admin_local_unlocked_v1';
  var IDB_NAME = 'infinity_showcase_db';
  var IDB_STORE = 'drafts';

  var state = {
    baseConfig: null,
    baseCatalog: null,
    config: null,
    catalog: null,
    pendingUploads: {}, // dataUrl -> { base64, ext, nameHint }
    deletedFiles: [],
    hasDraft: false,
    apiStatus: { available: false, configured: false, authenticated: false },
    appInitialized: false,
    isPublishing: false,
    page: 1,
    perPage: 25,
    editingImages: [],
    dirHandle: null
  };

  function $(id) { return document.getElementById(id); }

  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 3200);
  }

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function slugify(s) {
    return String(s || '').toLowerCase().trim()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || ('item-' + Date.now());
  }

  function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function deepMerge(target, source) {
    if (!source || typeof source !== 'object') return target;
    var out = Array.isArray(target) ? target.slice() : Object.assign({}, target);
    Object.keys(source).forEach(function (k) {
      var sv = source[k], tv = out[k];
      if (sv && typeof sv === 'object' && !Array.isArray(sv) && tv && typeof tv === 'object' && !Array.isArray(tv)) {
        out[k] = deepMerge(tv, sv);
      } else {
        out[k] = sv;
      }
    });
    return out;
  }

  function openDb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = function (e) { resolve(e.target.result); };
      req.onerror = function (e) { reject(e); };
    });
  }

  function idbGet(key) {
    if (!window.indexedDB) return Promise.resolve(null);
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction(IDB_STORE, 'readonly');
        var r = tx.objectStore(IDB_STORE).get(key);
        r.onsuccess = function () { resolve(r.result || null); };
        r.onerror = function () { resolve(null); };
      });
    }).catch(function () { return null; });
  }

  function idbPut(key, val) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(val, key);
        tx.oncomplete = resolve;
        tx.onerror = reject;
      });
    });
  }

  function clearDrafts() {
    localStorage.removeItem(STORAGE_CONFIG_KEY);
    localStorage.removeItem(STORAGE_CATALOG_FLAG);
    localStorage.removeItem(STORAGE_DELETES_KEY);
    state.pendingUploads = {};
    state.deletedFiles = [];
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete('catalog');
        tx.objectStore(IDB_STORE).delete('pendingUploads');
        tx.oncomplete = resolve;
      });
    }).catch(function () {});
  }

  function saveConfigDraft() {
    localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(state.config));
    state.hasDraft = true;
    updateDraftBadge();
  }

  function saveCatalogDraft() {
    state.hasDraft = true;
    updateDraftBadge();
    localStorage.setItem(STORAGE_CATALOG_FLAG, '1');
    localStorage.setItem(STORAGE_DELETES_KEY, JSON.stringify(state.deletedFiles || []));
    return Promise.all([
      idbPut('catalog', state.catalog),
      idbPut('pendingUploads', state.pendingUploads)
    ]);
  }

  function updateDraftBadge() {
    $('draft-pill').classList.toggle('visible', !!state.hasDraft);
  }

  function resolveAsset(rel) {
    if (!rel) return '';
    if (/^(https?:|data:|blob:|\/)/i.test(rel)) return rel;
    return '../' + rel;
  }

  function setPublishBox(kind, html) {
    var box = $('publish-progress-box');
    var txt = $('publish-progress-text');
    if (!html) {
      box.className = 'publish-progress-box';
      txt.innerHTML = '';
      return;
    }
    box.className = 'publish-progress-box visible' + (kind ? ' ' + kind : '');
    txt.innerHTML = html;
  }

  // Client-side image optimization: max 1600px, WebP (or JPEG fallback)
  function optimizeImageFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Failed to read image file.')); };
      reader.onload = function (ev) {
        var rawDataUrl = ev.target.result;
        var img = new Image();
        img.onerror = function () {
          // Non-raster or fallback: store raw
          var m = rawDataUrl.match(/^data:image\/([a-z0-9+]+);base64,(.+)$/i);
          resolve({
            dataUrl: rawDataUrl,
            base64: m ? m[2] : rawDataUrl.split(',')[1],
            ext: m ? (m[1].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg')) : 'png',
            nameHint: slugify(file.name.replace(/\.[^.]+$/, ''))
          });
        };
        img.onload = function () {
          var maxDim = 1600;
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);

          var mime = 'image/webp';
          var ext = 'webp';
          var outUrl = canvas.toDataURL(mime, 0.86);
          if (!outUrl.startsWith('data:image/webp')) {
            mime = 'image/jpeg';
            ext = 'jpg';
            outUrl = canvas.toDataURL(mime, 0.86);
          }
          var b64 = outUrl.split(',')[1] || '';
          resolve({
            dataUrl: outUrl,
            base64: b64,
            ext: ext,
            nameHint: slugify(file.name.replace(/\.[^.]+$/, ''))
          });
        };
        img.src = rawDataUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  function hexFromBytes(bytes) {
    return Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  function bytesFromHex(hex) {
    var clean = String(hex || '').trim();
    var out = new Uint8Array(clean.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    return out;
  }

  async function hashPasswordPbkdf2(password) {
    var salt = new Uint8Array(16);
    window.crypto.getRandomValues(salt);
    var iterations = 100000;
    var keyMaterial = await window.crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(String(password)),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    var bits = await window.crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: salt, iterations: iterations, hash: 'SHA-256' },
      keyMaterial,
      256
    );
    return {
      alg: 'PBKDF2-SHA256',
      iterations: iterations,
      salt: hexFromBytes(salt),
      hash: hexFromBytes(new Uint8Array(bits))
    };
  }

  async function verifyPasswordLocal(password, hashObj) {
    if (!password || !hashObj || hashObj.alg !== 'PBKDF2-SHA256') return false;
    var salt = bytesFromHex(hashObj.salt);
    var expected = bytesFromHex(hashObj.hash);
    if (!salt.length || !expected.length) return false;
    var keyMaterial = await window.crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(String(password)),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    var bits = await window.crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: salt, iterations: Number(hashObj.iterations) || 100000, hash: 'SHA-256' },
      keyMaterial,
      expected.length * 8
    );
    var derived = new Uint8Array(bits);
    if (derived.length !== expected.length) return false;
    var diff = 0;
    for (var i = 0; i < derived.length; i++) diff |= derived[i] ^ expected[i];
    return diff === 0;
  }

  function applyStatusUi() {
    var pill = $('mode-pill');
    if (state.apiStatus.available) {
      if (state.apiStatus.configured) {
        pill.textContent = 'Cloudflare Live Publish';
        pill.className = 'mode-pill';
        setPublishBox('', '');
      } else {
        pill.textContent = 'GitHub Token Needed';
        pill.className = 'mode-pill local';
        setPublishBox('err', state.apiStatus.error || 'Authenticated! Add <code>GITHUB_TOKEN</code> in Cloudflare Worker Settings → Variables and Secrets to enable live publishing.');
      }
      $('auth-user-chip').textContent = 'Session: Encrypted Cookie';
    } else {
      pill.textContent = 'Local Preview Mode';
      pill.className = 'mode-pill local';
      $('auth-user-chip').textContent = 'Local Mode (no /api/publish)';
    }
  }

  function checkServerStatus() {
    return fetch('../api/status', { cache: 'no-store', credentials: 'same-origin' })
      .then(async function (r) {
        var data = await r.json().catch(function () { return null; });
        if (data && typeof data.configured === 'boolean') {
          state.apiStatus = {
            available: true,
            configured: !!data.configured,
            authenticated: !!data.authenticated,
            error: data.error || '',
            repo: data.repo,
            branch: data.branch
          };
        } else if (r.status >= 500) {
          state.apiStatus = {
            available: true,
            configured: false,
            authenticated: false,
            error: 'Worker /api/status returned HTTP ' + r.status + '.'
          };
        } else {
          state.apiStatus = { available: false, configured: false, authenticated: false, error: '' };
        }
        applyStatusUi();
      })
      .catch(function () {
        state.apiStatus = { available: false, configured: false, authenticated: false, error: '' };
        applyStatusUi();
      });
  }

  function showDashboard() {
    $('lock-screen').style.display = 'none';
    $('admin-app').style.display = 'flex';
    updateDraftBadge();
    if (!state.appInitialized) {
      state.appInitialized = true;
      bindNavigation();
      bindFormsAndModals();
    }
    applyStatusUi();
    refreshAllViews();
  }

  function showLockScreen() {
    $('admin-app').style.display = 'none';
    $('lock-screen').style.display = 'flex';
    $('lock-passcode').value = '';
    $('lock-error').textContent = (state.apiStatus.available && !state.apiStatus.configured && state.apiStatus.error)
      ? state.apiStatus.error
      : '';
  }

  function initAuthGate() {
    var alreadyUnlocked = state.apiStatus.available
      ? state.apiStatus.authenticated
      : (sessionStorage.getItem(SESSION_LOCAL_UNLOCK) === '1');

    if (alreadyUnlocked) {
      showDashboard();
    } else {
      showLockScreen();
    }

    $('lock-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var pw = $('lock-passcode').value;
      var btn = $('lock-submit-btn');
      $('lock-error').textContent = '';
      btn.disabled = true;

      try {
        if (state.apiStatus.available) {
          var resp = await fetch('../api/login', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: pw })
          });
          var data = await resp.json().catch(function () { return {}; });
          if (!resp.ok || !data.ok) {
            throw new Error(data.error || 'Incorrect password.');
          }
          await checkServerStatus();
          showDashboard();
        } else {
          var hashObj = state.config && state.config.admin && state.config.admin.passwordHash;
          var ok = await verifyPasswordLocal(pw, hashObj);
          if (!ok) throw new Error('Incorrect password.');
          sessionStorage.setItem(SESSION_LOCAL_UNLOCK, '1');
          showDashboard();
        }
      } catch (err) {
        $('lock-error').textContent = err.message || 'Authentication failed.';
      } finally {
        btn.disabled = false;
      }
    });

    $('btn-lock-now').addEventListener('click', async function () {
      sessionStorage.removeItem(SESSION_LOCAL_UNLOCK);
      if (state.apiStatus.available) {
        try {
          await fetch('../api/logout', { method: 'POST', credentials: 'same-origin' });
          state.apiStatus.authenticated = false;
        } catch (e) {}
      }
      showLockScreen();
    });
  }

  // --- Boot ---
  function boot() {
    var hasCatalogFlag = !!localStorage.getItem(STORAGE_CATALOG_FLAG);
    Promise.all([
      fetch('../data/site-config.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }),
      fetch('../data/catalog.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }),
      hasCatalogFlag ? idbGet('catalog') : Promise.resolve(null),
      idbGet('pendingUploads'),
      checkServerStatus()
    ]).then(function (res) {
      state.baseConfig = res[0];
      state.baseCatalog = res[1];
      var cfgOverride = null;
      try {
        var raw = localStorage.getItem(STORAGE_CONFIG_KEY);
        if (raw) cfgOverride = JSON.parse(raw);
      } catch (e) {}
      try {
        var rawDel = localStorage.getItem(STORAGE_DELETES_KEY);
        if (rawDel) state.deletedFiles = JSON.parse(rawDel) || [];
      } catch (e) {}

      state.config = cfgOverride ? deepMerge(state.baseConfig, cfgOverride) : deepClone(state.baseConfig);
      state.catalog = res[2] ? res[2] : deepClone(state.baseCatalog);
      state.pendingUploads = res[3] || {};
      state.hasDraft = !!(cfgOverride || res[2] || (state.deletedFiles && state.deletedFiles.length));

      initAuthGate();
    }).catch(function (err) {
      alert('Failed to load ../data/catalog.json or ../data/site-config.json.\n' + err);
    });
  }

  function switchTab(tabId) {
    document.querySelectorAll('.nav-item').forEach(function (n) {
      n.classList.toggle('active', n.getAttribute('data-tab') === tabId);
    });
    document.querySelectorAll('.tab-pane').forEach(function (p) {
      p.classList.toggle('active', p.id === 'tab-' + tabId);
    });
    var activeNav = document.querySelector('.nav-item[data-tab="' + tabId + '"]');
    if (activeNav) $('topbar-title').textContent = activeNav.textContent;
  }

  function bindNavigation() {
    document.querySelectorAll('.nav-item').forEach(function (item) {
      item.addEventListener('click', function () {
        switchTab(item.getAttribute('data-tab'));
      });
    });
    $('qa-add-item').addEventListener('click', function () { switchTab('items'); openItemModal(null); });
    $('qa-add-col').addEventListener('click', function () { switchTab('collections'); openColModal(null); });
    $('qa-whatsapp').addEventListener('click', function () { switchTab('whatsapp'); });
    $('qa-publish').addEventListener('click', function () { switchTab('publish'); });
  }

  function refreshAllViews() {
    renderOverview();
    populateCollectionFilter();
    renderItemsTable();
    renderCollectionsTable();
    populateSettingsForms();
  }

  function renderOverview() {
    var prods = state.catalog.products || [];
    var vis = prods.filter(function (p) { return !p.hidden; }).length;
    var hid = prods.length - vis;
    var cols = (state.catalog.collections || []).filter(function (c) { return !c.hidden; }).length;
    $('stat-visible').textContent = vis;
    $('stat-hidden').textContent = hid;
    $('stat-collections').textContent = cols;
    $('stat-wa').textContent = (state.config.whatsapp && state.config.whatsapp.displayPhone) || '-';
  }

  function populateCollectionFilter() {
    var sel = $('items-col-filter');
    var cur = sel.value;
    var opts = '<option value="">All Collections</option>';
    (state.catalog.collections || []).forEach(function (c) {
      opts += '<option value="' + escHtml(c.slug) + '">' + escHtml(c.title) + '</option>';
    });
    sel.innerHTML = opts;
    sel.value = cur;
  }

  function getFilteredItems() {
    var q = ($('items-search').value || '').trim().toLowerCase();
    var col = $('items-col-filter').value;
    var vis = $('items-vis-filter').value;
    return (state.catalog.products || []).filter(function (p) {
      if (vis === 'visible' && p.hidden) return false;
      if (vis === 'hidden' && !p.hidden) return false;
      if (vis === 'featured' && !p.featured) return false;
      if (vis === 'custom' && !p.isCustom) return false;
      if (col && (p.categories || []).indexOf(col) === -1) return false;
      if (q) {
        var hay = (p.title + ' ' + p.slug + ' ' + (p.tags || []).join(' ') + ' ' + (p.variants || []).map(function (v) { return v.sku; }).join(' ')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function renderItemsTable() {
    var items = getFilteredItems();
    $('items-count-badge').textContent = items.length;
    var totalPages = Math.max(1, Math.ceil(items.length / state.perPage));
    if (state.page > totalPages) state.page = 1;
    var start = (state.page - 1) * state.perPage;
    var slice = items.slice(start, start + state.perPage);

    $('items-page-info').textContent = items.length
      ? 'Showing ' + (start + 1) + '–' + (start + slice.length) + ' of ' + items.length + ' (Page ' + state.page + ' / ' + totalPages + ')'
      : 'No matching items';

    var html = slice.map(function (p) {
      var img = resolveAsset((p.images && p.images[0]) || p.hoverImage || '');
      var viewUrl = p.isCustom ? ('../product.html?slug=' + encodeURIComponent(p.slug)) : ('../' + p.url);
      var badges = '';
      if (p.hidden) badges += '<span class="badge badge-hidden">Hidden</span> ';
      else badges += '<span class="badge badge-green">Visible</span> ';
      if (p.featured) badges += '<span class="badge badge-gold">Featured</span> ';
      if (p.isCustom) badges += '<span class="badge">Custom</span>';
      else if (p.edited) badges += '<span class="badge">Edited</span>';

      return (
        '<tr>' +
          '<td><img class="thumb" src="' + escHtml(img) + '" alt=""></td>' +
          '<td><strong>' + escHtml(p.title) + '</strong><div style="font-size:12px; color:var(--muted);">/' + escHtml(p.slug) + '</div></td>' +
          '<td style="max-width:200px; font-size:12px; color:var(--muted);">' + escHtml((p.categories || []).slice(0, 3).join(', ')) + '</td>' +
          '<td>' + ((p.variants && p.variants.length) || 1) + '</td>' +
          '<td>' + badges + '</td>' +
          '<td style="text-align:right; white-space:nowrap;">' +
            '<a class="btn btn-sm" href="' + escHtml(viewUrl) + '" target="_blank">View</a> ' +
            '<button type="button" class="btn btn-sm js-edit-item" data-slug="' + escHtml(p.slug) + '">Edit</button> ' +
            '<button type="button" class="btn btn-sm js-toggle-item" data-slug="' + escHtml(p.slug) + '">' + (p.hidden ? 'Show' : 'Hide') + '</button> ' +
            '<button type="button" class="btn btn-sm btn-danger js-del-item" data-slug="' + escHtml(p.slug) + '">Delete</button>' +
          '</td>' +
        '</tr>'
      );
    }).join('');

    $('items-tbody').innerHTML = html || '<tr><td colspan="6" style="text-align:center; padding:30px; color:var(--muted);">No items found.</td></tr>';

    $('items-tbody').querySelectorAll('.js-edit-item').forEach(function (b) {
      b.addEventListener('click', function () {
        var slug = b.getAttribute('data-slug');
        var item = state.catalog.products.find(function (x) { return x.slug === slug; });
        if (item) openItemModal(item);
      });
    });
    $('items-tbody').querySelectorAll('.js-toggle-item').forEach(function (b) {
      b.addEventListener('click', function () {
        var slug = b.getAttribute('data-slug');
        var item = state.catalog.products.find(function (x) { return x.slug === slug; });
        if (!item) return;
        item.hidden = !item.hidden;
        item.edited = true;
        saveCatalogDraft().then(function () {
          refreshAllViews();
          toast(item.hidden ? 'Item hidden from showcase' : 'Item restored to showcase');
        });
      });
    });
    $('items-tbody').querySelectorAll('.js-del-item').forEach(function (b) {
      b.addEventListener('click', function () {
        var slug = b.getAttribute('data-slug');
        if (!confirm('Remove "' + slug + '" permanently from the catalog?')) return;
        var item = state.catalog.products.find(function (x) { return x.slug === slug; });
        if (item && !item.isCustom && item.url && /^products\/[a-z0-9_-]+\.html$/i.test(item.url)) {
          if (state.deletedFiles.indexOf(item.url) === -1) state.deletedFiles.push(item.url);
        }
        state.catalog.products = state.catalog.products.filter(function (x) { return x.slug !== slug; });
        (state.catalog.collections || []).forEach(function (c) {
          c.productSlugs = (c.productSlugs || []).filter(function (s) { return s !== slug; });
        });
        saveCatalogDraft().then(function () {
          refreshAllViews();
          toast('Item removed from catalog (click Publish Live to push)');
        });
      });
    });
  }

  function renderCollectionsTable() {
    var cols = state.catalog.collections || [];
    var prods = state.catalog.products || [];
    $('cols-count-badge').textContent = cols.length;

    $('cols-tbody').innerHTML = cols.map(function (c) {
      var count = c.slug === 'all'
        ? prods.filter(function (p) { return !p.hidden; }).length
        : prods.filter(function (p) { return !p.hidden && ((p.categories || []).indexOf(c.slug) !== -1 || (c.productSlugs || []).indexOf(p.slug) !== -1); }).length;
      var img = resolveAsset(c.image || 'cdn/shop/files/92x25px-orign-logo-01_613fe3a2-c668-4a0a-8e1a-9e40ba6f1ae6.png');
      var viewUrl = c.isCustom ? ('../collection.html?slug=' + encodeURIComponent(c.slug)) : ('../' + c.url);
      return (
        '<tr>' +
          '<td><img class="thumb" src="' + escHtml(img) + '" alt=""></td>' +
          '<td><strong>' + escHtml(c.title) + '</strong><div style="font-size:12px; color:var(--muted);">/' + escHtml(c.slug) + '</div></td>' +
          '<td>' + count + '</td>' +
          '<td>' + (c.hidden ? '<span class="badge badge-hidden">Hidden</span>' : '<span class="badge badge-green">Visible</span>') + '</td>' +
          '<td style="text-align:right; white-space:nowrap;">' +
            '<a class="btn btn-sm" href="' + escHtml(viewUrl) + '" target="_blank">View</a> ' +
            '<button type="button" class="btn btn-sm js-edit-col" data-slug="' + escHtml(c.slug) + '">Edit</button> ' +
            (c.slug !== 'all' ? '<button type="button" class="btn btn-sm btn-danger js-del-col" data-slug="' + escHtml(c.slug) + '">Delete</button>' : '') +
          '</td>' +
        '</tr>'
      );
    }).join('');

    $('cols-tbody').querySelectorAll('.js-edit-col').forEach(function (b) {
      b.addEventListener('click', function () {
        var c = state.catalog.collections.find(function (x) { return x.slug === b.getAttribute('data-slug'); });
        if (c) openColModal(c);
      });
    });
    $('cols-tbody').querySelectorAll('.js-del-col').forEach(function (b) {
      b.addEventListener('click', function () {
        var slug = b.getAttribute('data-slug');
        if (!confirm('Delete collection "' + slug + '"? Products inside will remain in other collections.')) return;
        state.catalog.collections = state.catalog.collections.filter(function (x) { return x.slug !== slug; });
        saveCatalogDraft().then(function () {
          refreshAllViews();
          toast('Collection deleted');
        });
      });
    });
  }

  // --- Item Modal ---
  function renderImgChips() {
    $('it-img-chips').innerHTML = state.editingImages.map(function (src, i) {
      return '<div class="img-chip"><img src="' + escHtml(resolveAsset(src)) + '" alt=""><button type="button" data-idx="' + i + '" title="Remove">&times;</button></div>';
    }).join('');
    $('it-img-chips').querySelectorAll('button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.editingImages.splice(parseInt(btn.getAttribute('data-idx'), 10), 1);
        renderImgChips();
      });
    });
  }

  function addVariantRow(v) {
    var row = document.createElement('div');
    row.className = 'variant-row';
    row.innerHTML =
      '<input type="text" class="input v-title" placeholder="Option e.g. 24x36 inches" value="' + escHtml((v && v.title) || '') + '">' +
      '<input type="text" class="input v-sku" placeholder="SKU (optional)" value="' + escHtml((v && v.sku) || '') + '">' +
      '<input type="text" class="input v-price" placeholder="Price (optional)" value="' + escHtml((v && v.priceFormatted) || '') + '">' +
      '<button type="button" class="btn btn-sm btn-danger v-del">&times;</button>';
    row.querySelector('.v-del').addEventListener('click', function () { row.remove(); });
    $('it-variants-list').appendChild(row);
  }

  function openItemModal(item) {
    $('item-modal-title').textContent = item ? 'Edit Artwork / Item' : 'Add New Artwork / Item';
    $('it-orig-slug').value = item ? item.slug : '';
    $('it-title').value = item ? item.title : '';
    $('it-slug').value = item ? item.slug : '';
    $('it-tags').value = item ? (item.tags || []).join(', ') : '';
    $('it-price').value = item ? (item.priceFormatted || '') : '';
    $('it-desc').value = item ? (item.descriptionHtml || '') : '';
    $('it-featured').checked = !!(item && item.featured);
    $('it-hidden').checked = !!(item && item.hidden);

    state.editingImages = item ? (item.images || []).slice() : [];
    renderImgChips();

    var selectedCats = item ? (item.categories || []) : ['art-work'];
    $('it-cats-list').innerHTML = (state.catalog.collections || []).filter(function (c) { return c.slug !== 'all'; }).map(function (c) {
      var chk = selectedCats.indexOf(c.slug) !== -1 ? ' checked' : '';
      return '<label><input type="checkbox" value="' + escHtml(c.slug) + '"' + chk + '> ' + escHtml(c.title) + '</label>';
    }).join('');

    $('it-variants-list').innerHTML = '';
    var vars = (item && item.variants && item.variants.length) ? item.variants : [{ title: 'Default Title', sku: '', priceFormatted: '' }];
    vars.forEach(addVariantRow);

    $('item-modal').classList.add('open');
  }

  function openColModal(col) {
    $('col-modal-title').textContent = col ? 'Edit Collection' : 'Create Collection';
    $('co-orig-slug').value = col ? col.slug : '';
    $('co-title').value = col ? col.title : '';
    $('co-slug').value = col ? col.slug : '';
    $('co-image').value = col ? (col.image || '') : '';
    $('co-hidden').checked = !!(col && col.hidden);
    $('col-modal').classList.add('open');
  }

  function populateSettingsForms() {
    var c = state.config;
    var wa = c.whatsapp || {};
    var sc = c.showcase || {};
    var lbl = c.labels || {};
    var hp = c.homepage || {};
    var th = c.theme || {};

    $('wa-number').value = wa.number || '';
    $('wa-display-phone').value = wa.displayPhone || '';
    $('wa-detail-label').value = wa.detailButtonLabel || 'Inquire on WhatsApp';
    $('wa-card-label').value = wa.cardButtonLabel || 'Inquire on WhatsApp';
    $('wa-message').value = wa.defaultMessage || '';
    updateWaPreview();

    $('sc-show-prices').checked = !!sc.showPrices;
    $('sc-show-currency').checked = !!sc.showCurrencySwitcher;
    $('lbl-nav-cols').value = lbl.navCollectionsLabel || 'Collections';
    $('contact-email').value = (c.contact && c.contact.email) || '';
    $('footer-desc').value = (c.footer && c.footer.description) || '';

    $('theme-accent').value = th.accentColor || '#cb921e';
    $('hp-about-heading').value = hp.aboutHeading || 'About Us';
    $('hp-about-text').value = hp.aboutText || '';
    $('theme-custom-css').value = th.customCss || '';
  }

  function updateWaPreview() {
    var num = ($('wa-number').value || '').replace(/\D/g, '');
    var tpl = $('wa-message').value || '';
    var txt = tpl.replace(/\{title\}/g, 'PTERIPPUS - Acrylics on Canvas').replace(/\{variant\}/g, ' (24" x 36")').replace(/\{url\}/g, 'https://infinitystudio.live/products/pteripus.html');
    $('wa-preview').value = 'https://wa.me/' + num + '?text=' + encodeURIComponent(txt);
  }

  function downloadJson(filename, obj, compact) {
    var data = compact ? JSON.stringify(obj) : JSON.stringify(obj, null, 2);
    var blob = new Blob([data], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function preparePublishPayload() {
    var publishCatalog = deepClone(state.catalog);
    var publishConfig = deepClone(state.config);
    publishConfig.admin = {
      authMode: 'password-hash',
      passwordHash: (state.config && state.config.admin && state.config.admin.passwordHash) ||
        (state.baseConfig && state.baseConfig.admin && state.baseConfig.admin.passwordHash)
    };

    var rev = String(Date.now());
    publishCatalog.rev = rev;
    publishCatalog.hasPublishedEdits = true;

    var uploads = [];
    var urlToRepoPath = {};
    var counter = 0;

    function mapImage(src, slugHint) {
      if (!src || typeof src !== 'string') return src;
      if (!src.startsWith('data:')) return src;
      if (urlToRepoPath[src]) return urlToRepoPath[src];

      var pending = state.pendingUploads[src];
      var base64 = pending ? pending.base64 : (src.split(',')[1] || '');
      var ext = pending ? pending.ext : 'webp';
      if (!pending) {
        var mm = src.match(/^data:image\/([a-z0-9+]+);base64,/i);
        if (mm) ext = mm[1].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg');
      }
      counter++;
      var cleanHint = slugify(slugHint || (pending && pending.nameHint) || 'artwork').slice(0, 48);
      var repoPath = 'cdn/shop/products/custom/' + cleanHint + '-' + rev + '-' + counter + '.' + ext;
      urlToRepoPath[src] = repoPath;
      uploads.push({ path: repoPath, base64: base64 });
      return repoPath;
    }

    (publishCatalog.products || []).forEach(function (p) {
      if (Array.isArray(p.images) && p.images.length) {
        p.images = p.images.map(function (img) { return mapImage(img, p.slug); });
        p.hoverImage = mapImage(p.hoverImage || p.images[1] || p.images[0], p.slug);
      }
    });

    (publishCatalog.collections || []).forEach(function (c) {
      if (c.image) c.image = mapImage(c.image, 'col-' + c.slug);
    });

    return {
      catalog: publishCatalog,
      config: publishConfig,
      uploads: uploads,
      deletes: (state.deletedFiles || []).slice(0, 25),
      rev: rev
    };
  }

  function pollUntilLive(expectedRev, commitUrl, shortSha) {
    var attempts = 0;
    var maxAttempts = 40; // ~2 minutes

    function tick() {
      attempts++;
      fetch('../data/catalog.json?bust=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (live) {
          if (live && live.rev === expectedRev) {
            setPublishBox('ok', '<strong>Live!</strong> Cloudflare Pages finished deploying (<a href="' + escHtml(commitUrl) + '" target="_blank">commit ' + escHtml(shortSha) + '</a>). All visitors now see your updates.');
            toast('Changes are now live!');
            return;
          }
          if (attempts >= maxAttempts) {
            setPublishBox('ok', 'Committed (<a href="' + escHtml(commitUrl) + '" target="_blank">' + escHtml(shortSha) + '</a>). Cloudflare Pages build is still finishing — refresh the live site shortly.');
            return;
          }
          setPublishBox('', 'Committed (<a href="' + escHtml(commitUrl) + '" target="_blank">' + escHtml(shortSha) + '</a>). Waiting for Cloudflare Pages build to go live... (' + (attempts * 3) + 's)');
          setTimeout(tick, 3000);
        })
        .catch(function () {
          if (attempts < maxAttempts) setTimeout(tick, 3000);
        });
    }

    setTimeout(tick, 4000);
  }

  async function publishLive() {
    if (state.isPublishing) return;
    if (!state.apiStatus.available) {
      alert('Cloudflare Live Publish is only active on your deployed Cloudflare Pages site (with /api/publish). Locally, use "Save Directly to Local Folder" or "Export JSON" in the Publish & Export tab.');
      return;
    }
    if (!state.apiStatus.configured) {
      alert('GITHUB_TOKEN is not configured in Cloudflare Pages environment variables yet.');
      return;
    }

    var payload = preparePublishPayload();
    if (payload.uploads.length > 15) {
      alert('You have ' + payload.uploads.length + ' new images queued. Please publish up to 15 new uploaded images per batch.');
      return;
    }

    state.isPublishing = true;
    $('btn-publish-live').disabled = true;
    $('btn-publish-live-tab').disabled = true;
    setPublishBox('', 'Uploading ' + payload.uploads.length + ' image(s) and committing updates to GitHub...');

    try {
      var msgEl = $('pub-message');
      var customMsg = msgEl ? msgEl.value.trim() : '';
      var resp = await fetch('../api/publish', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          catalog: payload.catalog,
          config: payload.config,
          uploads: payload.uploads,
          deletes: payload.deletes,
          message: customMsg
        })
      });
      var data = await resp.json().catch(function () { return { ok: false, error: 'Invalid server response (' + resp.status + ')' }; });
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || ('Publish failed (' + resp.status + ')'));
      }

      // Sync local state to published snapshot and clear browser draft
      state.baseCatalog = payload.catalog;
      state.baseConfig = payload.config;
      state.catalog = deepClone(payload.catalog);
      state.config = deepClone(payload.config);
      await clearDrafts();
      state.hasDraft = false;
      updateDraftBadge();
      if (msgEl) msgEl.value = '';
      refreshAllViews();

      var shortSha = String(data.commitSha || '').slice(0, 7);
      setPublishBox('', 'Committed (<a href="' + escHtml(data.commitUrl) + '" target="_blank">' + escHtml(shortSha) + '</a>). Waiting for Cloudflare Pages build to go live...');
      pollUntilLive(payload.rev, data.commitUrl, shortSha);
    } catch (err) {
      setPublishBox('err', 'Publish failed: ' + escHtml(err.message));
      toast('Publish failed: ' + err.message);
    } finally {
      state.isPublishing = false;
      $('btn-publish-live').disabled = false;
      $('btn-publish-live-tab').disabled = false;
    }
  }

  async function saveToFolderDirect() {
    if (!window.showDirectoryPicker) {
      alert('Direct folder save requires Chrome or Edge. Downloading JSON files instead.');
      var p = preparePublishPayload();
      downloadJson('catalog.json', p.catalog, true);
      downloadJson('site-config.json', p.config, false);
      return;
    }
    try {
      var p = preparePublishPayload();
      var dir = state.dirHandle || await window.showDirectoryPicker({ mode: 'readwrite' });
      state.dirHandle = dir;

      if (p.uploads.length) {
        var cdnDir = await dir.getDirectoryHandle('cdn', { create: true });
        var shopDir = await cdnDir.getDirectoryHandle('shop', { create: true });
        var prodDir = await shopDir.getDirectoryHandle('products', { create: true });
        var customDir = await prodDir.getDirectoryHandle('custom', { create: true });
        for (var i = 0; i < p.uploads.length; i++) {
          var u = p.uploads[i];
          var fname = u.path.split('/').pop();
          var binStr = atob(u.base64);
          var bytes = new Uint8Array(binStr.length);
          for (var j = 0; j < binStr.length; j++) bytes[j] = binStr.charCodeAt(j);
          var fh = await customDir.getFileHandle(fname, { create: true });
          var fw = await fh.createWritable();
          await fw.write(bytes);
          await fw.close();
        }
      }

      var dataDir = await dir.getDirectoryHandle('data', { create: true });
      var catFile = await dataDir.getFileHandle('catalog.json', { create: true });
      var catW = await catFile.createWritable();
      await catW.write(JSON.stringify(p.catalog));
      await catW.close();

      var cfgFile = await dataDir.getFileHandle('site-config.json', { create: true });
      var cfgW = await cfgFile.createWritable();
      await cfgW.write(JSON.stringify(p.config, null, 2));
      await cfgW.close();

      await clearDrafts();
      state.catalog = p.catalog;
      state.config = p.config;
      state.hasDraft = false;
      updateDraftBadge();
      refreshAllViews();
      toast('Saved data/*.json and ' + p.uploads.length + ' image(s) directly to folder!');
    } catch (err) {
      if (err && err.name !== 'AbortError') {
        alert('Could not write directly to folder: ' + err.message);
      }
    }
  }

  function bindFormsAndModals() {
    $('items-search').addEventListener('input', function () { state.page = 1; renderItemsTable(); });
    $('items-col-filter').addEventListener('change', function () { state.page = 1; renderItemsTable(); });
    $('items-vis-filter').addEventListener('change', function () { state.page = 1; renderItemsTable(); });
    $('items-prev').addEventListener('click', function () { if (state.page > 1) { state.page--; renderItemsTable(); } });
    $('items-next').addEventListener('click', function () { state.page++; renderItemsTable(); });

    $('btn-new-item').addEventListener('click', function () { openItemModal(null); });
    $('item-modal-close').addEventListener('click', function () { $('item-modal').classList.remove('open'); });
    $('item-modal-cancel').addEventListener('click', function () { $('item-modal').classList.remove('open'); });

    $('it-title').addEventListener('input', function () {
      if (!$('it-orig-slug').value) $('it-slug').value = slugify($('it-title').value);
    });
    $('it-add-img-url').addEventListener('click', function () {
      var val = $('it-img-url').value.trim();
      if (!val) return;
      state.editingImages.push(val);
      $('it-img-url').value = '';
      renderImgChips();
    });
    $('it-img-upload').addEventListener('change', async function (e) {
      for (var i = 0; i < e.target.files.length; i++) {
        try {
          var opt = await optimizeImageFile(e.target.files[i]);
          state.pendingUploads[opt.dataUrl] = { base64: opt.base64, ext: opt.ext, nameHint: opt.nameHint };
          state.editingImages.push(opt.dataUrl);
        } catch (err) {
          toast(err.message);
        }
      }
      e.target.value = '';
      renderImgChips();
    });
    $('it-add-variant').addEventListener('click', function () { addVariantRow({}); });

    $('item-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var origSlug = $('it-orig-slug').value;
      var title = $('it-title').value.trim();
      var slug = slugify($('it-slug').value.trim() || title);
      var checkedCats = Array.prototype.map.call($('it-cats-list').querySelectorAll('input:checked'), function (c) { return c.value; });
      var tags = $('it-tags').value.split(',').map(function (t) { return t.trim(); }).filter(Boolean);
      var variants = Array.prototype.map.call($('it-variants-list').querySelectorAll('.variant-row'), function (r, idx) {
        var vt = r.querySelector('.v-title').value.trim() || 'Default Title';
        var vs = r.querySelector('.v-sku').value.trim();
        var vp = r.querySelector('.v-price').value.trim();
        return { id: String(Date.now() + idx), title: vt, sku: vs, priceFormatted: vp, price: parseFloat(vp.replace(/[^0-9.]/g, '')) || 0 };
      });

      var colsMap = {};
      (state.catalog.collections || []).forEach(function (c) { colsMap[c.slug] = c.title; });
      var existing = origSlug ? state.catalog.products.find(function (x) { return x.slug === origSlug; }) : null;

      if (!existing && state.catalog.products.some(function (x) { return x.slug === slug; })) {
        slug = slug + '-' + String(Date.now()).slice(-4);
      }

      var itemObj = existing ? existing : { id: String(Date.now()), order: state.catalog.products.length, isCustom: true };
      itemObj.slug = slug;
      itemObj.title = title;
      itemObj.url = itemObj.isCustom ? ('product.html?slug=' + encodeURIComponent(slug)) : (itemObj.url || ('products/' + slug + '.html'));
      itemObj.images = state.editingImages.slice();
      itemObj.hoverImage = state.editingImages[1] || state.editingImages[0] || '';
      itemObj.imagesUpdated = true;
      itemObj.categories = checkedCats;
      itemObj.categoryNames = checkedCats.map(function (s) { return colsMap[s] || s; });
      itemObj.categoriesUpdated = true;
      itemObj.tags = tags;
      itemObj.priceFormatted = $('it-price').value.trim();
      itemObj.price = parseFloat(itemObj.priceFormatted.replace(/[^0-9.]/g, '')) || 0;
      itemObj.variants = variants;
      itemObj.variantsUpdated = true;
      itemObj.descriptionHtml = $('it-desc').value;
      itemObj.featured = $('it-featured').checked;
      itemObj.hidden = $('it-hidden').checked;
      if (existing) itemObj.edited = true;

      if (!existing) {
        state.catalog.products.unshift(itemObj);
      }

      (state.catalog.collections || []).forEach(function (c) {
        c.productSlugs = (c.productSlugs || []).filter(function (s) { return s !== slug; });
        if (checkedCats.indexOf(c.slug) !== -1) c.productSlugs.unshift(slug);
      });

      saveCatalogDraft().then(function () {
        $('item-modal').classList.remove('open');
        refreshAllViews();
        toast(existing ? 'Artwork saved to draft (click Publish Live when ready)' : 'New artwork added (click Publish Live when ready)');
      });
    });

    // Collections Modal
    $('btn-new-col').addEventListener('click', function () { openColModal(null); });
    $('col-modal-close').addEventListener('click', function () { $('col-modal').classList.remove('open'); });
    $('col-modal-cancel').addEventListener('click', function () { $('col-modal').classList.remove('open'); });
    $('co-title').addEventListener('input', function () {
      if (!$('co-orig-slug').value) $('co-slug').value = slugify($('co-title').value);
    });
    $('co-img-upload').addEventListener('change', async function (e) {
      if (e.target.files[0]) {
        var opt = await optimizeImageFile(e.target.files[0]);
        state.pendingUploads[opt.dataUrl] = { base64: opt.base64, ext: opt.ext, nameHint: opt.nameHint };
        $('co-image').value = opt.dataUrl;
      }
    });
    $('col-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var orig = $('co-orig-slug').value;
      var title = $('co-title').value.trim();
      var slug = slugify($('co-slug').value.trim() || title);
      var existing = orig ? state.catalog.collections.find(function (x) { return x.slug === orig; }) : null;
      if (existing) {
        existing.title = title;
        existing.slug = slug;
        existing.image = $('co-image').value.trim();
        existing.hidden = $('co-hidden').checked;
        existing.edited = true;
      } else {
        state.catalog.collections.push({
          slug: slug,
          title: title,
          image: $('co-image').value.trim(),
          url: 'collection.html?slug=' + encodeURIComponent(slug),
          productSlugs: [],
          hidden: $('co-hidden').checked,
          isCustom: true
        });
      }
      saveCatalogDraft().then(function () {
        $('col-modal').classList.remove('open');
        refreshAllViews();
        toast(existing ? 'Collection updated!' : 'Collection created!');
      });
    });

    // WhatsApp & Showcase form
    $('wa-number').addEventListener('input', updateWaPreview);
    $('wa-message').addEventListener('input', updateWaPreview);
    $('form-whatsapp').addEventListener('submit', function (e) {
      e.preventDefault();
      state.config.whatsapp = {
        number: $('wa-number').value.replace(/\D/g, ''),
        displayPhone: $('wa-display-phone').value.trim(),
        detailButtonLabel: $('wa-detail-label').value.trim() || 'Inquire on WhatsApp',
        cardButtonLabel: $('wa-card-label').value.trim() || 'Inquire on WhatsApp',
        defaultMessage: $('wa-message').value
      };
      state.config.showcase.showPrices = $('sc-show-prices').checked;
      state.config.showcase.showCurrencySwitcher = $('sc-show-currency').checked;
      state.config.labels.navCollectionsLabel = $('lbl-nav-cols').value.trim() || 'Collections';
      state.config.contact.email = $('contact-email').value.trim();
      state.config.footer.description = $('footer-desc').value.trim();
      saveConfigDraft();
      renderOverview();
      toast('WhatsApp & Showcase settings saved to draft!');
    });

    // Theme & Homepage form
    $('form-customize').addEventListener('submit', function (e) {
      e.preventDefault();
      state.config.theme = state.config.theme || {};
      state.config.theme.accentColor = $('theme-accent').value;
      state.config.theme.customCss = $('theme-custom-css').value;
      state.config.homepage = state.config.homepage || {};
      state.config.homepage.aboutHeading = $('hp-about-heading').value.trim();
      state.config.homepage.aboutText = $('hp-about-text').value.trim();
      saveConfigDraft();
      toast('Theme & Homepage customization saved to draft!');
    });

    // Publish / Export / Import
    $('btn-publish-live').addEventListener('click', publishLive);
    $('btn-publish-live-tab').addEventListener('click', publishLive);
    $('btn-quick-export').addEventListener('click', function () {
      var p = preparePublishPayload();
      downloadJson('catalog.json', p.catalog, true);
      setTimeout(function () { downloadJson('site-config.json', p.config, false); }, 250);
      toast('Downloading catalog.json & site-config.json');
    });
    $('btn-dl-catalog').addEventListener('click', function () { downloadJson('catalog.json', preparePublishPayload().catalog, true); });
    $('btn-dl-config').addEventListener('click', function () { downloadJson('site-config.json', preparePublishPayload().config, false); });
    $('btn-fs-save').addEventListener('click', saveToFolderDirect);

    $('imp-catalog').addEventListener('change', function (e) {
      var f = e.target.files[0];
      if (!f) return;
      f.text().then(function (txt) {
        var parsed = JSON.parse(txt);
        if (!parsed.products || !parsed.collections) throw new Error('Invalid catalog.json');
        state.catalog = parsed;
        return saveCatalogDraft();
      }).then(function () {
        refreshAllViews();
        toast('Imported catalog.json!');
      }).catch(function (err) { alert(err.message); });
    });

    $('imp-config').addEventListener('change', function (e) {
      var f = e.target.files[0];
      if (!f) return;
      f.text().then(function (txt) {
        state.config = deepMerge(state.baseConfig, JSON.parse(txt));
        saveConfigDraft();
        refreshAllViews();
        toast('Imported site-config.json!');
      }).catch(function (err) { alert(err.message); });
    });

    $('btn-reset-drafts').addEventListener('click', function () {
      if (!confirm('Discard all unpublished browser drafts and reload from published data/*.json?')) return;
      clearDrafts().then(function () { window.location.reload(); });
    });

    // Security form (salted PBKDF2-SHA256 password update)
    $('form-security').addEventListener('submit', async function (e) {
      e.preventDefault();
      var p1 = $('sec-new-pass').value;
      var p2 = $('sec-confirm-pass').value;
      if (p1.length < 6) {
        alert('Password must be at least 6 characters.');
        return;
      }
      if (p1 !== p2) {
        alert('Passwords do not match.');
        return;
      }
      var newHash = await hashPasswordPbkdf2(p1);
      state.config.admin = {
        authMode: 'password-hash',
        passwordHash: newHash
      };
      saveConfigDraft();
      $('sec-new-pass').value = '';
      $('sec-confirm-pass').value = '';
      toast('Encrypted password hash updated in draft! Click Publish Live to apply.');
    });
  }

  boot();
})();
