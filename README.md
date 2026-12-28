# haggle goods — GitHub Pages Shared-Asset Storefront

Same `$0/mo` low-maintenance technical architecture as golden glow body oils, keeping **haggle goods**' own visual design, branding, menu, 1,614 products, and 490 collections.

## Files
- `index.html` — Lean storefront referencing only `assets/store.css?v=1` and `assets/store.js?v=1`.
- `assets/store.css` — Single shared stylesheet (including smooth sticky cart drawer scroll fix).
- `assets/store.js` — Single shared JS engine (`catalog.json` loader, `hg_shared_cart_v1` cart with synchronous price-sync, exact integer-cent PayPal Business Live JS SDK checkout, Formelle `7dbc9775-7ade-4d13-9f1e-6f53e2d4915e` `URLSearchParams` links).
- `catalog.json` — Single source of truth: 1,614 products, 490 collections, 3,421 exact product-to-collection links (zero private emails or supplier links).
- `admin/index.html` — Static `$0` Owner Admin Dashboard with Add/Edit/Hide/Show and optional browser-only Fine-Grained GitHub Token direct push.
- `CNAME` — `www.hagglegoods.store`.

## Before Going Live (1 Edit)
Open `assets/store.js` line 15 and replace `REPLACE_WITH_HAGGLE_GOODS_PAYPAL_LIVE_CLIENT_ID` with haggle goods' own **PayPal Business Live Client ID** (public client ID only — never paste a client secret).

## GitHub Pages Setup
1. Create or open repo `hagglegoods/<repo>` (e.g. `hagglegoods/haggle-goods`).
2. Push these files to `main` branch at `/ (root)`.
3. Go to **Settings → Pages → Build and deployment**: Source = `Deploy from a branch`, Branch = `main`, Folder = `/ (root)`.
4. Under **Custom domain**, enter `www.hagglegoods.store` and check **Enforce HTTPS** once DNS verifies.

## Squarespace DNS Setup (`www.hagglegoods.store`)
In **Squarespace → Domains → hagglegoods.store → DNS Settings**:
- **Keep all existing Email Security TXT records (`@`, `_dmarc`, `_domainkey`) and Google site verification TXT records untouched.**
- Add / update only these web routing records:
  - `CNAME` | Host: `www` | Data: `hagglegoods.github.io`
  - `A` | Host: `@` | Data: `185.199.108.153`
  - `A` | Host: `@` | Data: `185.199.109.153`
  - `A` | Host: `@` | Data: `185.199.110.153`
  - `A` | Host: `@` | Data: `185.199.111.153`
*(Previous Shopify records to keep in case you ever revert: `A @` → `23.227.38.65`, `CNAME www` → `shops.myshopify.com`.)*
