# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Shopify **OS 2.0 theme** based on Dawn, customized for the **"Annabelle"** brand by Codilar Technologies. It is primarily an R&D store for building and documenting two custom features:

- **Shop By Room** — an interactive shoppable room-image section with hotspot product markers (`SHOP-BY-ROOM-DOCUMENTATION.md`).
- **Share Cart** — generate a shareable cart link, optionally including a delivery address (`SHARE-CART-IMPLEMENTATION.md`).

Read the relevant doc before changing feature code. For Share Cart the source of truth is **`SHARE-CART-IMPLEMENTATION.md`**; the older `SHARE-CART-TECHNICAL-DESIGN.md` describes a superseded design and is kept only for history.

## Layout

Standard Shopify theme directories: `sections/`, `snippets/`, `templates/`, `layout/`, `assets/`, `config/`, `locales/`. Plus:

- `tests/` — Jest unit tests for theme JS.
- `share-cart-backend/` — orphaned older scaffold (`package.json` + `.env.example`, no `server.js`); ignore it.

The Share Cart **Scenario 2 backend is a separate hosted service behind the App Proxy at `/apps/cart-share`** — not a folder in this theme. It began as an Express app (formerly `app-backend/`, now removed locally; the code lives at `github.com/Ragavi6794/share-cart-backend` and is deployed on Render) and is being migrated to a **Shopify Remix app + Metaobjects** per `SHARE-CART-IMPLEMENTATION.md`. The theme is backend-agnostic: it only ever calls `/apps/cart-share/*`, so swapping the backend does not touch any theme file.

## Commands

Theme development (Shopify CLI; `Bash(shopify theme *)` is pre-allowed):

```bash
shopify theme dev          # local dev server with hot reload
shopify theme push         # push to a theme on the store
shopify theme pull         # pull theme + settings from the store
shopify theme check        # lint Liquid / theme
```

Tests (run from `tests/`):

```bash
cd tests && npm install
npx jest                       # run all (the npm "test" script is a no-op placeholder)
npx jest shop-by-room          # single file
npx jest -t "resolveVariant"   # single test by name
```

Share Cart Scenario 2 backend — a Shopify Remix app created and run **outside this repo** (see `SHARE-CART-IMPLEMENTATION.md` §11):

```bash
shopify app init     # scaffold the Remix template (interactive — needs Partner login)
shopify app dev      # local dev + auto-creates a tunnel and sets the App Proxy URL
shopify app deploy   # push app + proxy config
```

## Conventions

- **Annabelle sections** are prefixed `annabelle-*` (e.g. `annabelle-header.liquid`, `annabelle-pdp.liquid`) and back the brand's custom templates. Generic Dawn sections coexist unprefixed (`cart-drawer.liquid`, `collection-list.liquid`, etc.). The cart template's main section is `annabelle-cart.liquid`.
- **Custom feature JS is vanilla, dependency-free, ASCII-only, and wrapped in an IIFE** (`shop-by-room.js`, `share-cart.js`). Match this style — no frameworks or build steps for theme assets. (The Scenario 2 restore JS is **inlined in the backend's landing HTML**, not a theme asset — see Feature specifics.)
- **Liquid → JS handoff** is via globals injected in the Liquid (e.g. `window.SBR_I18N`, `window.SBR_MONEY_FORMAT` for Shop By Room; `window.SHARE_CART_I18N` for Share Cart) and `data-*` attributes. Both JS modules early-return when their root element is absent, so they are safe to load globally.
- **Money formatting** mirrors Shopify's `formatMoney` placeholder tokens (`{{amount}}`, `{{amount_no_decimals}}`, etc.); keep parity if you change it.
- **Pure utility functions** in `shop-by-room.js` (e.g. `money`, `salePct`, `resolveVariant`, `variantLabel`) are unit-tested. The test file re-implements them inline and quotes the source — **if you change one of these functions, update the matching copy in `tests/shop-by-room.test.js`** or the test silently drifts.

## Rules

These constraints are mandatory for all feature work:

- **No external JavaScript libraries** — feature JS stays vanilla and dependency-free.
- **Follow Shopify Liquid best practices** — idiomatic Liquid, theme-check clean.
- **WCAG 2.1 accessibility** — semantic markup, keyboard operability, ARIA where needed, sufficient contrast.
- **All user-facing text must use locales** — no hardcoded strings; add keys to `locales/` and reference via `{{ 'key' | t }}` (Liquid) or injected i18n globals (JS).
- **No comments in Liquid files.**

## Feature specifics

**Shop By Room** is configured entirely through Theme Customizer **section blocks** (up to 20 hotspots) — *not* metaobjects/metafields, despite earlier doc versions mentioning them. The popup card HTML is built in JS (`SBRCard._build()`); there is no modal snippet for it. The hotspot pin toggles its own card open/closed (its `+` icon rotates into an `×`), and all card-internal clicks `stopPropagation` so they don't bubble to the pin underneath. Files: `sections/shop-by-room.liquid`, `assets/shop-by-room.{js,css}`.

**Share Cart** — full guide in `SHARE-CART-IMPLEMENTATION.md`. Two scenarios, decided by the cart button's `data-include-address` (from `settings.share_cart_include_address`, which has `visible_if: "{{ settings.share_cart_enabled }}"`); the whole feature is gated by `{% if settings.share_cart_enabled %}`. Works identically on Plus and non-Plus (Ajax Cart API + cart permalinks + App Proxy only).

- **Scenario 1** (`data-include-address` falsy, no backend): `share-cart.js` reads `/cart.js` and builds a native permalink `/cart/<variant>:<qty>,...?storefront=true`. The `?storefront=true` lands the recipient on the **cart page** (not straight to checkout). Permalinks can't carry properties/selling plans — a Shopify limit.
- **Scenario 2** (`data-include-address="true"`): the modal collects a delivery address; `share-cart.js` captures the full cart (per-line `properties` + `sellingPlanId`, cart `note` + `attributes`) and `POST`s it to `/apps/cart-share/create`, then shares `/apps/cart-share/<token>`.

Restore (Scenario 2): the backend's `GET /:token` branches on `Accept`. A **browser** gets a **self-contained plain-HTML landing page** with the restore JS and UI strings **inlined** — deliberately not `application/liquid`/theme `t`/`asset_url`, because the live theme may lack our keys/asset (which caused "translation missing" + no restore). That inline script re-fetches the token as JSON, **REPLACES** the cart (`/cart/clear.js` → `/cart/add.js` → `/cart/update.js`), falls back to per-item adds on an atomic `422`, folds the shared address into cart attributes (`Shared Delivery *`), and shows partial / none-available / invalid (404) / expired (410) messages. The address is AES-256-GCM encrypted at rest; only an opaque token is ever in the URL.

**Canonical theme files:** `sections/annabelle-cart.liquid` (renders `#share-cart-btn` + the i18n script + loads `share-cart.js`, near the checkout button), `snippets/share-cart-modal.liquid` (`#sc-*` ids incl. `#sc-country`), `assets/share-cart.js`. Settings `share_cart_enabled` + `share_cart_include_address`; locale keys under `share_cart`.

**Orphaned / unused (left in place):** `sections/cart-share.liquid` (a redundant standalone Share Cart section — do **not** also add it to the cart template or you get two buttons), `assets/share-cart-restore.js` + `sections/cart-share-restore.liquid` (external restore path, superseded by the inlined backend landing), `assets/share-cart.css`, and `templates/page.cart-share.json` (now a plain `main-page`). `assets/share.js` is stock Dawn's `share-button` web component, unrelated to this feature.
