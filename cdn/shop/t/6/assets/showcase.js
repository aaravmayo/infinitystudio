(function (window, document) {
  'use strict';

  var WA_ICON_SVG = '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M16.004 2.667C8.64 2.667 2.667 8.64 2.667 16c0 2.356.618 4.656 1.792 6.683L2.55 29.45l6.943-1.821A13.28 13.28 0 0 0 16.004 29.333C23.368 29.333 29.34 23.36 29.34 16S23.368 2.667 16.004 2.667zm7.775 18.88c-.324.912-1.897 1.744-2.616 1.852-.672.101-1.524.144-2.46-.153-.568-.18-1.298-.42-2.231-.824-3.927-1.696-6.491-5.646-6.687-5.908-.195-.262-1.595-2.122-1.595-4.048 0-1.926 1.008-2.872 1.366-3.264.358-.392.781-.49 1.042-.49.26 0 .521.002.749.014.24.012.562-.091.879.671.324.781 1.104 2.695 1.201 2.891.098.195.163.423.033.685-.13.261-.195.424-.39.652-.195.228-.41.509-.586.684-.195.195-.398.406-.171.797.228.392 1.013 1.671 2.176 2.708 1.495 1.333 2.755 1.746 3.146 1.941.391.196.619.163.847-.098.228-.261.977-1.14 1.238-1.531.26-.391.521-.326.879-.195.358.13 2.279 1.075 2.669 1.27.391.196.651.294.749.457.097.163.097.944-.227 1.856z"/></svg>';
  var EYE_ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';

  var STORAGE_CONFIG_KEY = 'infinity_admin_config_v1';
  var STORAGE_CATALOG_FLAG = 'infinity_admin_has_catalog_v1';
  var IDB_NAME = 'infinity_showcase_db';
  var IDB_STORE = 'drafts';

  function detectRootPrefix() {
    var scripts = document.querySelectorAll('script[src]');
    for (var i = 0; i < scripts.length; i++) {
      var src = scripts[i].getAttribute('src') || '';
      var idx = src.indexOf('cdn/shop/t/6/assets/showcase.js');
      if (idx !== -1) return src.slice(0, idx);
    }
    return '';
  }

  var ROOT_PREFIX = detectRootPrefix();

  function escHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function assetUrl(rel) {
    if (!rel) return '';
    if (/^(https?:|data:|blob:|\/)/i.test(rel)) return rel;
    return ROOT_PREFIX + rel;
  }

  function productHref(p) {
    if (!p) return '#';
    if (p.isCustom || !p.url) {
      return ROOT_PREFIX + 'product.html?slug=' + encodeURIComponent(p.slug);
    }
    return ROOT_PREFIX + p.url;
  }

  function collectionHref(c) {
    if (!c) return '#';
    if (c.isCustom || !c.url) {
      return ROOT_PREFIX + 'collection.html?slug=' + encodeURIComponent(c.slug);
    }
    return ROOT_PREFIX + c.url;
  }

  function deepMerge(target, source) {
    if (!source || typeof source !== 'object') return target;
    var out = Array.isArray(target) ? target.slice() : Object.assign({}, target);
    Object.keys(source).forEach(function (key) {
      var sv = source[key];
      var tv = out[key];
      if (sv && typeof sv === 'object' && !Array.isArray(sv) && tv && typeof tv === 'object' && !Array.isArray(tv)) {
        out[key] = deepMerge(tv, sv);
      } else {
        out[key] = sv;
      }
    });
    return out;
  }

  function readIdbCatalog() {
    return new Promise(function (resolve) {
      if (!window.indexedDB || !localStorage.getItem(STORAGE_CATALOG_FLAG)) {
        resolve(null);
        return;
      }
      try {
        var req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = function (e) {
          var db = e.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        req.onsuccess = function (e) {
          var db = e.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) { resolve(null); return; }
          var tx = db.transaction(IDB_STORE, 'readonly');
          var getReq = tx.objectStore(IDB_STORE).get('catalog');
          getReq.onsuccess = function () { resolve(getReq.result || null); };
          getReq.onerror = function () { resolve(null); };
        };
        req.onerror = function () { resolve(null); };
      } catch (err) {
        resolve(null);
      }
    });
  }

  function fetchJson(relPath) {
    return fetch(ROOT_PREFIX + relPath, { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  function buildWhatsAppUrl(config, product, variantLabel, overrideUrl) {
    var wa = (config && config.whatsapp) || {};
    var num = String(wa.number || '919500070548').replace(/\D/g, '');
    var tpl = wa.defaultMessage || 'Hello Infinity Studio, I would like to inquire about "{title}"{variant}.\nLink: {url}';
    var title = product ? product.title : 'Infinity Studio Artwork';
    var cleanVar = variantLabel && variantLabel !== 'Default Title' ? ' (' + variantLabel + ')' : '';
    var pageLink = overrideUrl || (product ? new URL(productHref(product), window.location.href).href : window.location.href);
    var text = tpl
      .replace(/\{title\}/g, title)
      .replace(/\{variant\}/g, cleanVar)
      .replace(/\{url\}/g, pageLink);
    return 'https://wa.me/' + num + '?text=' + encodeURIComponent(text);
  }

  function renderProductCardHtml(p, config) {
    var img1 = assetUrl((p.images && p.images[0]) || p.hoverImage || '');
    var img2 = assetUrl(p.hoverImage || (p.images && p.images[1]) || '');
    var href = productHref(p);
    var waHref = buildWhatsAppUrl(config, p, '', new URL(href, window.location.href).href);
    var waLabel = (config.whatsapp && config.whatsapp.cardButtonLabel) || 'Inquire on WhatsApp';
    var priceHtml = p.priceFormatted && p.price > 0
      ? '<b class="price">' + escHtml(p.priceFormatted) + '</b>'
      : '';

    return (
      '<div class="col-6 p-0 col-lg-3 showcase-dyn-col">' +
        '<div class="col-12">' +
        '<div class="product-item-v2" data-product-slug="' + escHtml(p.slug) + '">' +
          '<div class="product-header position-relative">' +
            '<a href="' + escHtml(href) + '" class="d-block img">' +
              '<img src="' + escHtml(img1) + '" data-src="' + escHtml(img1) + '" class="img-fluid w-100 lazyload" alt="' + escHtml(p.title) + '">' +
              (img2 && img2 !== img1
                ? '<img src="' + escHtml(img2) + '" data-src="' + escHtml(img2) + '" class="img-hover img-fluid lazyload" alt="' + escHtml(p.title) + '">'
                : '') +
            '</a>' +
            '<div class="product-action d-flex">' +
              '<a href="' + escHtml(href) + '" class="showcase-view-card" title="View Artwork"><span class="opacity">' + EYE_ICON_SVG + '</span></a>' +
              '<a href="' + escHtml(waHref) + '" target="_blank" rel="noopener" class="showcase-wa-card" data-product-slug="' + escHtml(p.slug) + '" title="' + escHtml(waLabel) + '"><span class="opacity">' + WA_ICON_SVG + '</span></a>' +
            '</div>' +
          '</div>' +
          '<div class="product-body">' +
            '<a href="' + escHtml(href) + '"><h3 class="product-title">' + escHtml(p.title) + '</h3></a>' +
            priceHtml +
          '</div>' +
        '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function applyGlobalConfig(config) {
    var sc = config.showcase || {};
    document.body.classList.toggle('showcase-show-prices', !!sc.showPrices);
    document.body.classList.toggle('showcase-show-currency', !!sc.showCurrencySwitcher);

    if (config.theme && config.theme.accentColor) {
      document.documentElement.style.setProperty('--showcase-accent', config.theme.accentColor);
    }

    if (config.theme && config.theme.customCss) {
      var customStyle = document.getElementById('showcase-custom-css');
      if (!customStyle) {
        customStyle = document.createElement('style');
        customStyle.id = 'showcase-custom-css';
        document.head.appendChild(customStyle);
      }
      customStyle.textContent = config.theme.customCss;
    }

    if (config.labels && config.labels.navCollectionsLabel) {
      document.querySelectorAll('header a.link-1[href*="collections/art-work"]').forEach(function (el) {
        el.textContent = config.labels.navCollectionsLabel;
        el.setAttribute('title', config.labels.navCollectionsLabel);
      });
    }

    if (config.footer && config.footer.description) {
      var fdes = document.querySelector('#shopify-section-footer .footer-column-1 .des');
      if (fdes) fdes.textContent = config.footer.description;
    }
  }

  function updateWhatsAppLinksInDom(config, productsBySlug) {
    document.querySelectorAll('a.showcase-wa-card').forEach(function (a) {
      var slug = a.getAttribute('data-product-slug');
      var card = a.closest('.product-item-v2');
      var titleEl = card ? card.querySelector('.product-title, .title-product a, .title-product') : null;
      var linkEl = card ? card.querySelector('a[href*="products/"], a[href*="product.html"]') : null;
      var p = (slug && productsBySlug[slug]) || {
        slug: slug || '',
        title: titleEl ? titleEl.textContent.trim() : 'Infinity Studio Artwork',
        url: slug ? 'products/' + slug + '.html' : ''
      };
      var absUrl = linkEl ? new URL(linkEl.getAttribute('href'), window.location.href).href : window.location.href;
      a.setAttribute('href', buildWhatsAppUrl(config, p, '', absUrl));
      if (config.whatsapp && config.whatsapp.cardButtonLabel) {
        a.setAttribute('title', config.whatsapp.cardButtonLabel);
      }
    });
  }

  function wireSearch(config, catalog) {
    var products = (catalog.products || []).filter(function (p) { return !p.hidden; });
    var collections = (catalog.collections || []).filter(function (c) { return !c.hidden; });

    function searchItems(q) {
      var query = (q || '').trim().toLowerCase();
      if (!query) return { products: [], collections: [] };
      var tokens = query.split(/\s+/).filter(Boolean);
      var matchedProds = products.filter(function (p) {
        var hay = (p.title + ' ' + (p.tags || []).join(' ') + ' ' + (p.categoryNames || []).join(' ')).toLowerCase();
        return tokens.every(function (t) { return hay.indexOf(t) !== -1; });
      });
      var matchedCols = collections.filter(function (c) {
        return (c.title + ' ' + c.slug).toLowerCase().indexOf(query) !== -1;
      });
      return { products: matchedProds, collections: matchedCols };
    }

    var desktopInput = document.querySelector('#search-box .js-ajax-search');
    var resultBox = document.querySelector('#search-box .js-search-result');
    var desktopForm = document.querySelector('#search-box form.hd-search-form');

    function renderSearchOverlay(q) {
      if (!resultBox) return;
      var trimmed = (q || '').trim();
      if (!trimmed) {
        resultBox.innerHTML = '';
        return;
      }
      var res = searchItems(trimmed);
      var total = res.products.length;
      if (total === 0 && res.collections.length === 0) {
        resultBox.innerHTML = '<div class="showcase-search-status"><span>No artworks found for "' + escHtml(trimmed) + '"</span></div>';
        return;
      }
      var allUrl = ROOT_PREFIX + 'collections/all.html?q=' + encodeURIComponent(trimmed);
      var html = '<div class="showcase-search-status"><span>' + total + ' artwork' + (total === 1 ? '' : 's') + ' found</span>' +
        (total > 8 ? '<a href="' + escHtml(allUrl) + '" style="color:#cb921e">View all results &rarr;</a>' : '') + '</div>';
      html += '<div class="showcase-search-list">';
      res.products.slice(0, 10).forEach(function (p) {
        var img = assetUrl((p.images && p.images[0]) || p.hoverImage || '');
        var href = productHref(p);
        var wa = buildWhatsAppUrl(config, p, '', new URL(href, window.location.href).href);
        html += '<div class="showcase-search-item">' +
          '<a href="' + escHtml(href) + '"><img src="' + escHtml(img) + '" alt="' + escHtml(p.title) + '"></a>' +
          '<div class="showcase-search-item-info">' +
            '<a class="showcase-search-item-title" href="' + escHtml(href) + '">' + escHtml(p.title) + '</a>' +
            '<div class="showcase-search-item-meta">' + escHtml((p.categoryNames || []).slice(0, 2).join(' · ')) + '</div>' +
          '</div>' +
          '<a class="showcase-search-wa" href="' + escHtml(wa) + '" target="_blank" rel="noopener">WhatsApp</a>' +
        '</div>';
      });
      html += '</div>';
      resultBox.innerHTML = html;
    }

    if (desktopInput) {
      var timer;
      desktopInput.addEventListener('input', function () {
        clearTimeout(timer);
        var val = desktopInput.value;
        timer = setTimeout(function () { renderSearchOverlay(val); }, 120);
      });
    }

    if (desktopForm) {
      desktopForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var q = desktopInput ? desktopInput.value.trim() : '';
        if (q) {
          window.location.href = ROOT_PREFIX + 'collections/all.html?q=' + encodeURIComponent(q);
        }
      });
    }

    var mobForm = document.querySelector('form.hdmb-search-form');
    if (mobForm) {
      mobForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var inp = mobForm.querySelector('input[name="q"]');
        var q = inp ? inp.value.trim() : '';
        if (q) {
          window.location.href = ROOT_PREFIX + 'collections/all.html?q=' + encodeURIComponent(q);
        }
      });
    }
  }

  function wireContactAndNewsletter(config) {
    // Contact form -> WhatsApp + feedback
    var contactForm = document.querySelector('#contact_form, .contact-form form');
    if (contactForm) {
      contactForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var name = (contactForm.querySelector('[name="contact[name]"]') || contactForm.querySelector('input[type="text"]') || {}).value || '';
        var email = (contactForm.querySelector('[name="contact[email]"]') || contactForm.querySelector('input[type="email"]') || {}).value || '';
        var msg = (contactForm.querySelector('[name="contact[body]"]') || contactForm.querySelector('textarea') || {}).value || '';
        var num = String((config.whatsapp && config.whatsapp.number) || '919500070548').replace(/\D/g, '');
        var fullMsg = 'Hello Infinity Studio,\nName: ' + name + '\nEmail: ' + email + '\nInquiry: ' + msg;
        var waUrl = 'https://wa.me/' + num + '?text=' + encodeURIComponent(fullMsg);
        window.open(waUrl, '_blank', 'noopener');
        var fb = contactForm.querySelector('.showcase-form-feedback');
        if (!fb) {
          fb = document.createElement('div');
          fb.className = 'showcase-form-feedback';
          contactForm.appendChild(fb);
        }
        fb.innerHTML = 'Opening WhatsApp to send your inquiry. You can also email us directly at <a href="mailto:' + escHtml(config.contact.email || 'reji@infinitystudio.live') + '">' + escHtml(config.contact.email || 'reji@infinitystudio.live') + '</a>.';
      });
    }

    // Newsletter form
    var newsForm = document.getElementById('mc-embedded-subscribe-form');
    if (newsForm) {
      newsForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var emailInp = newsForm.querySelector('input[type="email"]');
        var email = emailInp ? emailInp.value.trim() : '';
        if (!email) return;
        try {
          var list = JSON.parse(localStorage.getItem('infinity_subscribers_v1') || '[]');
          if (list.indexOf(email) === -1) list.push(email);
          localStorage.setItem('infinity_subscribers_v1', JSON.stringify(list));
        } catch (err) {}
        var fb = newsForm.parentNode.querySelector('.showcase-form-feedback');
        if (!fb) {
          fb = document.createElement('div');
          fb.className = 'showcase-form-feedback';
          newsForm.parentNode.appendChild(fb);
        }
        fb.textContent = 'Thank you for subscribing to Infinity Studio updates.';
        if (emailInp) emailInp.value = '';
      });
    }
  }

  function wireProductDetail(config, catalog, productsBySlug, isDraft) {
    var pathSlugMatch = window.location.pathname.match(/\/products\/([^/]+)\.html$/);
    var urlParams = new URLSearchParams(window.location.search);
    var slug = urlParams.get('slug') || (pathSlugMatch ? pathSlugMatch[1] : '');
    var isDynamicTemplate = /\/product\.html$/.test(window.location.pathname);

    if (!slug && !isDynamicTemplate) return;
    var product = productsBySlug[slug];

    var detailRoot = document.querySelector('.product-detail');
    if (!detailRoot) return;

    if ((!product || product.hidden) && (isDynamicTemplate || catalog.hasPublishedEdits || isDraft)) {
      var titleMissing = !product ? 'Artwork Not Found' : 'Artwork Currently Unavailable';
      var descMissing = !product ? 'This artwork is no longer listed in the showcase.' : 'This work is not currently listed in the showcase.';
      detailRoot.innerHTML = '<div class="container py-5 text-center text-white"><h2>' + titleMissing + '</h2><p>' + descMissing + '</p><a href="' + ROOT_PREFIX + 'collections/all.html" class="btn-whatsapp-inquire mt-3">Browse All Works</a></div>';
      return;
    }

    // Hydrate dynamic template, admin draft, or published edited/custom product
    if (product && (isDynamicTemplate || isDraft || product.isCustom || product.edited)) {
      document.title = product.title + ' – ' + (config.siteName || 'Infinity');
      var bc = detailRoot.querySelector('.bread-crumb label');
      if (bc) bc.textContent = product.title;
      var titleA = detailRoot.querySelector('.product-title a');
      if (titleA) {
        titleA.textContent = product.title;
        titleA.setAttribute('href', productHref(product));
      } else {
        var titleH3 = detailRoot.querySelector('.product-title');
        if (titleH3) titleH3.textContent = product.title;
      }

      var descEl = detailRoot.querySelector('#description');
      if (descEl && product.descriptionHtml != null) {
        descEl.innerHTML = product.descriptionHtml;
      }

      var catWrap = detailRoot.querySelector('.product-category');
      if (catWrap && product.categories && product.categories.length) {
        var colsMap = {};
        (catalog.collections || []).forEach(function (c) { colsMap[c.slug] = c; });
        catWrap.innerHTML = '<label>Category:</label> ' + product.categories.map(function (cslug, idx) {
          var col = colsMap[cslug] || { slug: cslug, title: (product.categoryNames && product.categoryNames[idx]) || cslug };
          return '<a href="' + escHtml(collectionHref(col)) + '">' + escHtml(col.title) + (idx < product.categories.length - 1 ? ',' : '.') + '</a>';
        }).join(' ');
      }

      var tagWrap = detailRoot.querySelector('.product-tags');
      if (tagWrap && product.tags) {
        tagWrap.innerHTML = '<label>Tags:</label> ' + product.tags.map(function (t, idx) {
          return '<a href="' + ROOT_PREFIX + 'collections/all.html?q=' + encodeURIComponent(t) + '">' + escHtml(t) + (idx < product.tags.length - 1 ? ',' : '') + '</a>';
        }).join(' ');
      }

      if (isDynamicTemplate || product.imagesUpdated) {
        var slider = detailRoot.querySelector('.product-images .my-row');
        if (slider && product.images && product.images.length) {
          slider.innerHTML = product.images.map(function (src, i) {
            var u = assetUrl(src);
            return '<div class="img-main-item position-relative" data-slick="' + (i + 1) + '"><img src="' + escHtml(u) + '" alt="' + escHtml(product.title) + '" class="engoj_img_main img-fluid w-100"></div>';
          }).join('');
        }
      }
    }

    // Rebuild variants if dynamic template, edited, or static wrapper is empty
    var varWrap = detailRoot.querySelector('.showcase-variants-wrap');
    if (product && varWrap && (isDynamicTemplate || product.variantsUpdated || !varWrap.querySelector('#productSelect'))) {
      var opts = (product.variants && product.variants.length) ? product.variants : [{ id: 'default', title: 'Default Title', sku: '', priceFormatted: product.priceFormatted || '' }];
      var selectHtml = '<select class="engoj-except-select2 product-single__variants" id="productSelect" name="id">' +
        opts.map(function (v, idx) {
          return '<option value="' + escHtml(v.id || idx) + '" data-sku="' + escHtml(v.sku || '') + '"' + (idx === 0 ? ' selected' : '') + '>' + escHtml(v.title) + (v.priceFormatted ? ' - ' + escHtml(v.priceFormatted) : '') + '</option>';
        }).join('') + '</select>';
      var swatchHtml = '';
      if (opts.length > 1 || (opts.length === 1 && opts[0].title && opts[0].title !== 'Default Title')) {
        var optLabel = (product.optionNames && product.optionNames[0]) || 'Option';
        swatchHtml = '<div class="swatch clearfix" data-option-index="0"><p class="engo-swatch-label">' + escHtml(optLabel) + ':</p>' +
          opts.map(function (v, idx) {
            var sid = 'swatch-dyn-' + idx;
            return '<div class="none swatch-element available" data-style="square" data-value="' + escHtml(v.title) + '">' +
              '<input id="' + sid + '" name="option-0" type="radio" value="' + escHtml(v.title) + '"' + (idx === 0 ? ' checked' : '') + '>' +
              '<label for="' + sid + '" style="font-weight:400;">' + escHtml(v.title) + '</label>' +
            '</div>';
          }).join('') + '</div>';
      }
      varWrap.innerHTML = selectHtml + swatchHtml;
    }

    // Wire variant swatches + select -> WhatsApp inquiry URL & price
    var selectEl = document.getElementById('productSelect');
    var waBtn = detailRoot.querySelector('.js-wa-inquire');
    var priceSpan = detailRoot.querySelector('.engoj_price_main');

    function getSelectedVariantLabel() {
      var checked = detailRoot.querySelectorAll('.swatch input[type="radio"]:checked');
      if (checked.length) {
        return Array.prototype.map.call(checked, function (r) { return r.value; }).join(' / ');
      }
      if (selectEl && selectEl.selectedIndex >= 0) {
        var optText = selectEl.options[selectEl.selectedIndex].textContent || '';
        return optText.split(' - ')[0].trim();
      }
      return '';
    }

    function syncInquiryState() {
      var label = getSelectedVariantLabel();
      if (selectEl && label) {
        for (var i = 0; i < selectEl.options.length; i++) {
          var t = selectEl.options[i].textContent.split(' - ')[0].trim();
          if (t === label) {
            selectEl.selectedIndex = i;
            if (priceSpan) {
              var parts = selectEl.options[i].textContent.split(' - ');
              if (parts.length > 1) priceSpan.textContent = parts[1].trim();
            }
            break;
          }
        }
      }
      if (waBtn) {
        var targetProd = product || { slug: slug, title: (detailRoot.querySelector('.product-title') || {}).textContent || slug, url: 'products/' + slug + '.html' };
        waBtn.setAttribute('href', buildWhatsAppUrl(config, targetProd, label, window.location.href));
        if (config.whatsapp && config.whatsapp.detailButtonLabel) {
          var span = waBtn.querySelector('span');
          if (span) span.textContent = config.whatsapp.detailButtonLabel;
        }
      }
    }

    detailRoot.querySelectorAll('.swatch input[type="radio"]').forEach(function (radio) {
      radio.addEventListener('change', syncInquiryState);
    });
    if (selectEl) {
      selectEl.addEventListener('change', syncInquiryState);
      if (!detailRoot.querySelector('.swatch') && selectEl.options.length > 1) {
        selectEl.classList.add('has-no-swatches');
      }
    }
    syncInquiryState();

    // Hide any deleted or hidden related products
    detailRoot.parentNode.querySelectorAll('.product-item-v2[data-product-slug]').forEach(function (card) {
      var rslug = card.getAttribute('data-product-slug');
      if (rslug && (!productsBySlug[rslug] || productsBySlug[rslug].hidden)) {
        var col = card.closest('[class*="col-"]');
        if (col) col.style.display = 'none';
      }
    });
  }

  function wireCollectionPage(config, catalog, productsBySlug, isDraft) {
    var pathMatch = window.location.pathname.match(/\/collections\/([^/_]+)(?:_page-(\d+))?\.html$/);
    var urlParams = new URLSearchParams(window.location.search);
    var isDynamicCol = /\/collection\.html$/.test(window.location.pathname);
    var colSlug = urlParams.get('slug') || (pathMatch ? pathMatch[1] : '');

    if (!colSlug && !isDynamicCol) return;

    var grid = document.querySelector('.grid-uniform');
    if (!grid) return;

    var colsBySlug = {};
    (catalog.collections || []).forEach(function (c) { colsBySlug[c.slug] = c; });
    var colObj = colsBySlug[colSlug];

    if (isDynamicCol && colObj) {
      document.title = colObj.title + ' – ' + (config.siteName || 'Infinity');
      var h2 = document.querySelector('.wrap-bread-crumb h2, .bread-crumb strong, .title-page');
      if (h2) h2.textContent = colObj.title;
      var bc = document.querySelector('.bread-crumb label, .bread-crumb strong');
      if (bc) bc.textContent = colObj.title;
    }

    var state = {
      q: urlParams.get('q') || '',
      sort: urlParams.get('sort_by') || 'manual',
      tag: urlParams.get('tag') || '',
      page: parseInt(urlParams.get('page') || (pathMatch && pathMatch[2]) || '1', 10) || 1,
      perPage: 16
    };

    var hasHiddenInCollection = (catalog.products || []).some(function (p) {
      return p.hidden && (colSlug === 'all' || (p.categories || []).indexOf(colSlug) !== -1);
    });
    var hasCustomInCollection = (catalog.products || []).some(function (p) {
      return (p.isCustom || p.categoriesUpdated) && (colSlug === 'all' || (p.categories || []).indexOf(colSlug) !== -1);
    });

    function getCollectionItems() {
      var list = (catalog.products || []).filter(function (p) {
        if (p.hidden) return false;
        if (!colSlug || colSlug === 'all') return true;
        if ((p.categories || []).indexOf(colSlug) !== -1) return true;
        if (colObj && colObj.productSlugs && colObj.productSlugs.indexOf(p.slug) !== -1) return true;
        return false;
      });
      if (state.q) {
        var toks = state.q.toLowerCase().split(/\s+/).filter(Boolean);
        list = list.filter(function (p) {
          var hay = (p.title + ' ' + (p.tags || []).join(' ') + ' ' + (p.categoryNames || []).join(' ')).toLowerCase();
          return toks.every(function (t) { return hay.indexOf(t) !== -1; });
        });
      }
      if (state.tag) {
        var tg = state.tag.toLowerCase();
        list = list.filter(function (p) {
          return (p.tags || []).some(function (t) { return t.toLowerCase() === tg; }) ||
            (p.categories || []).some(function (c) { return c.toLowerCase() === tg; }) ||
            p.title.toLowerCase().indexOf(tg) !== -1;
        });
      }
      if (state.sort === 'title-ascending') {
        list.sort(function (a, b) { return a.title.localeCompare(b.title); });
      } else if (state.sort === 'title-descending') {
        list.sort(function (a, b) { return b.title.localeCompare(a.title); });
      } else if (state.sort === 'price-ascending') {
        list.sort(function (a, b) { return (a.price || 0) - (b.price || 0); });
      } else if (state.sort === 'price-descending') {
        list.sort(function (a, b) { return (b.price || 0) - (a.price || 0); });
      } else if (state.sort === 'created-descending') {
        list.sort(function (a, b) { return (b.order || 0) - (a.order || 0); });
      }
      return list;
    }

    function renderGrid() {
      var items = getCollectionItems();
      var foundEl = document.querySelector('.collection-option .found');
      if (foundEl) {
        foundEl.textContent = "We've got " + items.length + ' artwork' + (items.length === 1 ? '' : 's') + ' for you';
      }
      var totalPages = Math.max(1, Math.ceil(items.length / state.perPage));
      if (state.page > totalPages) state.page = 1;
      var slice = items.slice((state.page - 1) * state.perPage, state.page * state.perPage);

      if (!slice.length) {
        grid.innerHTML = '<div class="showcase-empty-state"><h4>No artworks match your selection.</h4><p><a href="' + escHtml(ROOT_PREFIX + 'collections/all.html') + '">View all works</a></p></div>';
      } else {
        grid.innerHTML = slice.map(function (p) { return renderProductCardHtml(p, config); }).join('');
      }

      // Update pagination
      var oldPag = document.querySelector('.pagi-nav, .showcase-pagination');
      var existingWrap = document.getElementById('showcase-dyn-pagination');
      if (!existingWrap) {
        existingWrap = document.createElement('div');
        existingWrap.id = 'showcase-dyn-pagination';
        existingWrap.className = 'showcase-pagination';
        grid.parentNode.appendChild(existingWrap);
      }
      if (oldPag && oldPag !== existingWrap) oldPag.style.display = 'none';

      if (totalPages > 1) {
        var btns = '';
        for (var i = 1; i <= totalPages; i++) {
          if (totalPages > 9 && i > 2 && i < totalPages - 1 && Math.abs(i - state.page) > 2) {
            if (i === 3 || i === totalPages - 2) btns += '<span class="px-2">…</span>';
            continue;
          }
          btns += '<button type="button" class="showcase-page-btn ' + (i === state.page ? 'active' : '') + '" data-page="' + i + '">' + i + '</button>';
        }
        existingWrap.innerHTML = btns;
        existingWrap.style.display = 'flex';
        existingWrap.querySelectorAll('.showcase-page-btn').forEach(function (b) {
          b.addEventListener('click', function () {
            state.page = parseInt(b.getAttribute('data-page'), 10);
            renderGrid();
            window.scrollTo({ top: grid.getBoundingClientRect().top + window.scrollY - 100, behavior: 'smooth' });
          });
        });
      } else {
        existingWrap.style.display = 'none';
      }
    }

    // Intercept sidebar search + inject inline filter-tab search
    var filterTabRow = document.querySelector('#filter-tab .row');
    if (filterTabRow && !filterTabRow.querySelector('.showcase-inline-filter-search')) {
      var box = document.createElement('div');
      box.className = 'widget showcase-inline-filter-search col-12 col-md-4';
      box.innerHTML = '<h2 class="title">Search Works</h2><input type="search" placeholder="Filter by title or tag..." value="' + escHtml(state.q) + '">';
      filterTabRow.insertBefore(box, filterTabRow.firstChild);
      var fInp = box.querySelector('input');
      var fTimer;
      fInp.addEventListener('input', function () {
        clearTimeout(fTimer);
        fTimer = setTimeout(function () {
          state.q = fInp.value.trim();
          state.page = 1;
          renderGrid();
        }, 150);
      });
    }
    var sideSearch = document.querySelector('.widget-search input');
    var sideSearchForm = document.querySelector('.widget-search form');
    if (sideSearch) {
      sideSearch.value = state.q;
      var stimer;
      sideSearch.addEventListener('input', function () {
        clearTimeout(stimer);
        stimer = setTimeout(function () {
          state.q = sideSearch.value.trim();
          state.page = 1;
          renderGrid();
        }, 150);
      });
    }
    if (sideSearchForm) {
      sideSearchForm.addEventListener('submit', function (e) {
        e.preventDefault();
        state.q = sideSearch ? sideSearch.value.trim() : '';
        state.page = 1;
        renderGrid();
      });
    }

    // Intercept filter tags & color swatches (kill Shopify collection.js AJAX)
    document.querySelectorAll('.filter-tag a, .filter-tag label').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var inp = el.previousElementSibling;
        var val = (inp && inp.value) || el.textContent.trim();
        if (state.tag === val) {
          state.tag = '';
          el.classList.remove('showcase-filter-active');
        } else {
          document.querySelectorAll('.filter-tag .showcase-filter-active').forEach(function (x) { x.classList.remove('showcase-filter-active'); });
          state.tag = val;
          el.classList.add('showcase-filter-active');
        }
        state.page = 1;
        renderGrid();
      }, true);
    });

    // Intercept sort-by dropdown
    document.querySelectorAll('.sort-by a[href*="sort_by"], .sort-by li a, select#SortBy').forEach(function (el) {
      if (el.tagName === 'SELECT') {
        el.addEventListener('change', function () {
          state.sort = el.value;
          state.page = 1;
          renderGrid();
        });
      } else {
        el.addEventListener('click', function (e) {
          e.preventDefault();
          var href = el.getAttribute('href') || '';
          var m = href.match(/sort_by=([^&]+)/);
          if (m) state.sort = decodeURIComponent(m[1]);
          else {
            var txt = el.textContent.trim().toLowerCase();
            if (txt.indexOf('a-z') !== -1) state.sort = 'title-ascending';
            else if (txt.indexOf('z-a') !== -1) state.sort = 'title-descending';
            else if (txt.indexOf('low to high') !== -1) state.sort = 'price-ascending';
            else if (txt.indexOf('high to low') !== -1) state.sort = 'price-descending';
            else if (txt.indexOf('new to old') !== -1) state.sort = 'created-descending';
            else state.sort = 'manual';
          }
          state.page = 1;
          renderGrid();
        });
      }
    });

    if (isDynamicCol || state.q || state.tag || urlParams.get('sort_by') || isDraft || catalog.hasPublishedEdits || hasHiddenInCollection || hasCustomInCollection) {
      renderGrid();
    }
  }

  function wireCollectionsIndex(config, catalog, isDraft) {
    var listRow = document.querySelector('.list-category.row');
    if (!listRow) return;
    if (!isDraft && !catalog.hasPublishedEdits && !(catalog.collections || []).some(function (c) { return c.isCustom || c.hidden || c.edited; })) return;

    var visibleCols = (catalog.collections || []).filter(function (c) { return !c.hidden && c.slug !== 'all'; });
    var products = (catalog.products || []).filter(function (p) { return !p.hidden; });
    listRow.innerHTML = visibleCols.map(function (c) {
      var count = products.filter(function (p) {
        return (p.categories || []).indexOf(c.slug) !== -1 || (c.productSlugs || []).indexOf(p.slug) !== -1;
      }).length;
      var href = collectionHref(c);
      var img = assetUrl(c.image || 'cdn/shop/files/92x25px-orign-logo-01_613fe3a2-c668-4a0a-8e1a-9e40ba6f1ae6.png');
      return (
        '<div class="col-12 col-sm-6 col-lg-4 mb-3 mb-md-5">' +
          '<div class="img_ef1">' +
            '<a href="' + escHtml(href) + '" class="d-block"><img src="' + escHtml(img) + '" alt="' + escHtml(c.title) + '" title="' + escHtml(c.title) + '" class="w-100"></a>' +
          '</div>' +
          '<div class="text-center">' +
            '<h3 class="mt-15">' + escHtml(c.title) + '</h3>' +
            '<div class="margin-bottom-20">' + count + ' Item' + (count === 1 ? '' : 's') + ' total</div>' +
            '<a href="' + escHtml(href) + '" class="shop-button">View Collection</a>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }

  function wireHomepageOverrides(config, catalog, productsBySlug, isDraft) {
    if (!document.getElementById('shopify-section-1603792885c3f29e10')) return;

    // Hide deleted or hidden featured products on homepage
    document.querySelectorAll('.product-item-v2[data-product-slug]').forEach(function (card) {
      var slug = card.getAttribute('data-product-slug');
      if (slug && (!productsBySlug[slug] || productsBySlug[slug].hidden)) {
        var wrap = card.closest('.slick-slide, [class*="col-"]');
        if (wrap) wrap.style.display = 'none';
      }
    });

    var hp = config.homepage || {};
    var aboutH = document.querySelector('#shopify-section-16034308403b3b95ce h2, #shopify-section-16034308403b3b95ce h3');
    if (aboutH && hp.aboutHeading) aboutH.textContent = hp.aboutHeading;
    var aboutP = document.querySelector('#shopify-section-16034308403b3b95ce p');
    if (aboutP && hp.aboutText) aboutP.textContent = hp.aboutText;
  }

  function init() {
    Promise.all([
      fetchJson('data/site-config.json'),
      fetchJson('data/catalog.json'),
      readIdbCatalog()
    ]).then(function (results) {
      var baseConfig = results[0] || {};
      var baseCatalog = results[1] || { collections: [], products: [] };
      var idbCatalog = results[2];

      var configOverride = null;
      try {
        var rawCfg = localStorage.getItem(STORAGE_CONFIG_KEY);
        if (rawCfg) configOverride = JSON.parse(rawCfg);
      } catch (e) {}

      var isDraft = !!(configOverride || idbCatalog);
      var config = configOverride ? deepMerge(baseConfig, configOverride) : baseConfig;
      var catalog = idbCatalog || baseCatalog;

      var productsBySlug = {};
      (catalog.products || []).forEach(function (p) { productsBySlug[p.slug] = p; });

      window.INFINITY_SHOWCASE = {
        config: config,
        catalog: catalog,
        productsBySlug: productsBySlug,
        buildWhatsAppUrl: function (p, v) { return buildWhatsAppUrl(config, p, v); },
        productHref: productHref,
        collectionHref: collectionHref,
        assetUrl: assetUrl
      };

      applyGlobalConfig(config);
      updateWhatsAppLinksInDom(config, productsBySlug);
      wireSearch(config, catalog);
      wireContactAndNewsletter(config);
      wireProductDetail(config, catalog, productsBySlug, isDraft);
      wireCollectionPage(config, catalog, productsBySlug, isDraft);
      wireCollectionsIndex(config, catalog, isDraft);
      wireHomepageOverrides(config, catalog, productsBySlug, isDraft);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window, document);
