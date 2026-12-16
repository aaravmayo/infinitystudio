# Infinity Studio Offline Website Mirror (`GEMINI.md`)

This workspace (`d:\Infinitystudio Scrape`) is a complete offline static mirror of **`https://infinitystudio.live`** (a Shopify storefront showcasing artist Reji G. Joseph's artwork and merchandise), scraped on **2026-12-05**.

> **Note about `agents.md`:** The [agents.md](./agents.md) file in this folder was scraped from `https://infinitystudio.live/agents.md` (Shopify's public UCP/Shop agent instructions for the live store). It is **not** project instructions for editing this local static mirror.

---

## Directory Structure & Inventory

Total scraped website: **2,723 files (~257.30 MB)** (excluding this `GEMINI.md`):

- **Root pages**
  - `index.html` — Storefront homepage (`154,963` bytes)
  - `collections.html` — Collections index (`145,913` bytes)
  - `agents.md` — Scraped Shopify UCP/Shop discovery doc (`5,623` bytes)
- **`products/`** — **555** HTML pages (`145.97 MB`), one per product (`/products/<handle>`).
- **`collections/`** — **223** HTML pages (`45.54 MB`):
  - **29 base collections:** `aldebaran.html`, `all.html`, `art-merchandise.html`, `art-work.html`, `bags.html`, `canvas-prints.html`, `canvas.html`, `coffee-cup.html`, `cotton-drawstring-backpacks.html`, `euphory.html`, `glow.html`, `hulk.html`, `kid-t-shirt.html`, `life.html`, `limited-editions.html`, `meditate.html`, `men-t-shirts.html`, `mingati.html`, `mouse-pad.html`, `new-arrival.html`, `polo-t-shirts.html`, `pterippus.html`, `rigel.html`, `shere-khan.html`, `sika.html`, `t-shrits.html` *(sic, upstream slug)*, `tote-bags.html`, `women-t-shirts.html`, `yuma.html`.
  - **Paginated pages:** `<collection>_page-<N>.html` (e.g., `collections/all_page-2.html`).
- **`pages/`** — **7** HTML pages (`0.91 MB`): `about-us.html`, `coming-soon.html`, `contact.html`, `faqs.html`, `privacy-policy.html`, `technical-details.html`, `terms-of-service.html`.
- **`policies/`** — **4** HTML pages (`0.50 MB`): `privacy-policy.html`, `refund-policy.html`, `shipping-policy.html`, `terms-of-service.html`.
- **`blogs/`** — **2** HTML pages (`0.26 MB`): `blogs/news.html`, `blogs/news/charity.html`.
- **`cdn/`** — **1,877** files (`62.26 MB`):
  - `cdn/shop/t/6/assets/` — Theme CSS, JS, fonts, icons (`timber_2.scss.css`, `style-main.scss.css`, `engo-customize.scss.css`, `bootstrap.min.css`, `slick.css`, `slick-theme.css`, `jquery.fancybox.min.css`, `threesixty.css`, `flaticon.css`, `font-awesome.min.css`, `pagefly.*.css`, `timber.js`, `engo-plugins.js`, `engo-scripts.js`, `ajax-cart.js`, `collection.js`, `quickview.js`, `threesixty.min.js`, `Flaticon.woff2`, `fontawesome-webfont.woff2`, etc.).
  - `cdn/shop/files/` — Site banners, logos, category imagery.
  - `cdn/shop/products/` — Product/artwork images (primary/full-res variants referenced in HTML).
  - `cdn/shopifycloud/` — Shopify storefront JS/assets (`option_selection`, `api.jquery`, `load_feature`, `portable-wallets`, etc.).
- **`external/`** — **51** files (`1.57 MB`) across `ajax.googleapis.com` (jQuery 1.11.0), `cdn.shopify.com` (45 files), `cdn.pagefly.io`, `enormapps.com`, `i.pinimg.com`, `schema.org`, `shopoe.net`.
- **`services/`** — **1** file (`services/javascripts/currencies.js`).

---

## How the Mirror Was Built

1. **Link & asset rewriting (offline-browsable):**
   - Internal `<a href>` and `<link rel="canonical|next|prev">` URLs were rewritten to relative local `.html` paths.
   - `/collections/<col>/products/<prod>` links were canonicalized to `../products/<prod>.html` to avoid 10× product duplication.
   - `<link>` stylesheets/icons, `<script src>`, `<img src/data-src/data-mce-src>`, `<source>/<video>`, inline `style`, `<style>`, and CSS `url(...)` / `@import` references were rewritten to relative local paths (stripping `?v=...` / `?variant=...` while preserving `#fragments` like `#iefix` / `#Flaticon`).
   - Lazy-loaded `<img>` tags with `data-src` and no `src` had their rewritten `data-src` copied into `src` so images render offline immediately.
   - Only primary/referenced images were downloaded (redundant thumbnail `srcset` widths were not present/downloaded).

2. **Intentionally excluded URLs:**
   - Transactional/non-public Shopify routes: `/cart`, `/checkout`, `/checkouts/internal/preloads.js`, `/account/login`, `/buy/`, `/admin`, `/search`, `/sf_*`, `?sort_by=`, `monorail-edge.shopifysvc.com`.

3. **Scraper script & raw HTML cache (stored outside workspace):**
   - Script: `C:\Users\aarav\.gemini\antigravity\brain\3f57fb74-c841-4141-a639-8ebace7298cf\scratch\scrape_infinitystudio.py`
   - Raw unrewritten HTML cache: `C:\Users\aarav\.gemini\antigravity\brain\3f57fb74-c841-4141-a639-8ebace7298cf\scratch\raw_cache\pages`
   - *Tip if re-scraping:* `infinitystudio.live` enforces Shopify HTML rate limits (`HTTP 429` without `Retry-After`) under high concurrency; the script paces HTML requests at `~2.2 req/s` with shared cooldown backoff.

---

## Local Serving & Known Harmless Errors

Serve the site locally (including over LAN):

```powershell
python -m http.server 8000 -b 0.0.0.0 -d "d:\Infinitystudio Scrape"
```

When browsing via `python -m http.server`, the following server/console responses are **expected and harmless** for a static Shopify mirror (all pages, styles, fonts, and artwork still return `200`):

- **`404` on ES module dynamic chunks** (`/external/cdn.shopify.com/shopifycloud/shop-js/modules/v2/chunk.*.esm.js`, `client.*.esm.js`) — dynamically `import()`ed by `loader.init-shop-cart-sync.en.esm.js` (Shop Pay/cart sync widget; not needed for static browsing).
- **`501 Unsupported method ('POST')`** on `/.well-known/shopify/monorail/...`, `/.well-known/shopify/fec/produce`, `/api/unstable/graphql.json` — background Shopify analytics & live Storefront API `POST` calls rejected by Python's static HTTP server.
- **`404` on runtime/excluded Shopify endpoints** (`/web-pixels@...`, `/sf_private_access_tokens`, `/checkouts/internal/preloads.js`).
- **`404` on upstream-missing theme assets** (`cdn/shop/t/6/assets/fonts/slick.woff`, `fonts/slick.ttf`, `Flaticon.svg`, `img/bg-section2-home1.jpg`) — these also return `404` on the live `infinitystudio.live` CDN; `Flaticon.woff2` and `fontawesome-webfont.woff2` load `200`.
- **`400` (`\x16\x03\x01...`)** — TLS `ClientHello` sent by a client/script attempting HTTPS against the plain HTTP server.
- **Upstream HTML typo:** Some template links contain literal `href="javascrip: void(0)"` in the original Shopify theme.

---

## Working Notes for Future Tasks

- **Static editing / cleanup:** Because all 793 `.html` files share Shopify theme boilerplate, bulk changes (e.g., removing tracking/Shopify runtime scripts, fixing `javascrip: void(0)`, building a client-side search index or static JSON catalog, or converting to another framework) can either transform the HTML files in place or regenerate cleanly from `raw_cache\pages` via `scrape_infinitystudio.py`.
- **Live cart/checkout/search:** Do not work offline because there is no Shopify backend; adding local search/cart requires building static client-side JS (e.g., indexing `products/*.html` into JSON + `localStorage` cart).
