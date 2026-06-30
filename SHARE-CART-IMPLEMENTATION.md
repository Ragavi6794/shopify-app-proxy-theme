# Share Cart — Complete Implementation & Development Guide

> **Status:** Final source of truth (2026-06-25). Supersedes `SHARE-CART-TECHNICAL-DESIGN.md`.
>
> A configurable **Share Cart** feature for Shopify, built with a **Shopify Remix /
> React Router app** (`@shopify/shopify-app-react-router`) + **App Proxy** +
> **Metaobjects**. Works on both **Shopify Plus and Non-Plus** stores.

| Piece | Where |
|---|---|
| **Theme** (storefront button, modal, settings) | `R&D store` theme — `assets/share-cart.js`, `snippets/share-cart.liquid`, `config/settings_schema.json`, `locales/en.default.json` |
| **App** (proxy routes, Admin GraphQL, metaobject storage) | `share-cart-app` (separate repo) — `app/routes/apps.cart-share.create.jsx`, `app/routes/apps.cart-share.$token.jsx` |
| **Host** | Render web service (stable public URL — no tunnel) |
| **Dev store** | `rnd-store-9869.myshopify.com` |

---

## Table of contents

1. [Requirement](#1-requirement)
2. [Merchant configuration](#2-merchant-configuration)
3. [Architecture & data flow](#3-architecture--data-flow)
4. [Design rationale — why each building block](#4-design-rationale--why-each-building-block)
5. [Scenario 1 — permalink (no backend)](#5-scenario-1--permalink-no-backend)
6. [Scenario 2 — token URL + Metaobject](#6-scenario-2--token-url--metaobject)
7. [Theme implementation](#7-theme-implementation)
8. [App implementation (Remix + Metaobjects)](#8-app-implementation-remix--metaobjects)
9. [App Proxy configuration](#9-app-proxy-configuration)
10. [Security & PII](#10-security--pii)
11. [Edge cases & how they're handled](#11-edge-cases--how-theyre-handled)
12. [Deployment (Render)](#12-deployment-render)
13. [Development journey — issues we hit & fixes](#13-development-journey--issues-we-hit--fixes)
14. [Testing / QA checklist](#14-testing--qa-checklist)
15. [Known production notes](#15-known-production-notes)
16. [Reference documentation](#16-reference-documentation)
17. [File map](#17-file-map)

---

## 1. Requirement

Implement a configurable Share Cart that lets a merchant:

1. **Enable / disable** the feature (hide the CTA when off).
2. **Optionally include the delivery address** in the shared link.

Two scenarios, decided by the address toggle:

- **Scenario 1 — address OFF:** native **Shopify cart permalink** (variant IDs + quantities):
  ```
  https://store.com/cart/123456789:2,987654321:1
  ```
- **Scenario 2 — address ON:** cart permalinks can't carry an address, so a **token-based URL**.
  Cart + address are stored server-side in a **Metaobject** keyed by a token; only the token is in the URL:
  ```
  https://store.com/apps/cart-share/{token}
  ```

Opening either link restores the cart on the recipient's device; Scenario 2 also shows the address for
confirmation. Invalid/expired links are handled gracefully and **no PII is exposed in the URL**.

---

## 2. Merchant configuration

Theme Customizer → **Theme settings → Share Cart** (`config/settings_schema.json`).

| Setting | id | Behaviour |
|---|---|---|
| **Enable Share Cart** | `enable_share_cart` | Master switch. OFF → no CTA, no Share Cart markup rendered. |
| **Include Address in Shared Cart** | `share_cart_include_address` | Visible only when Share Cart is enabled (`visible_if: "{{ settings.enable_share_cart }}"`). ON → Scenario 2 (token). OFF → Scenario 1 (permalink). |

The button exposes the address toggle via a data attribute; `assets/share-cart.js` branches on
`btn.dataset.includeAddress === "true"`.

---

## 3. Architecture & data flow

```
                    ┌─────────────────────────────────────────────────────────┐
   CREATE (Scenario 2)                                                          │
  Theme JS  ──POST /apps/cart-share/create──▶  App Proxy  ──▶  Remix App        │
 (share-cart.js)        (storefront domain)     (Shopify)      (Render)         │
                                                    authenticate.public.appProxy│  HMAC verify
                                                          Admin GraphQL         │
                                                        metaobjectCreate        │
                                                   Metaobject "share_cart"      │
                                                   (token, cart_data,           │
                                                    address_data, expiry)       │
                    ◀────────  { ok, token, shareUrl: /apps/cart-share/<token> }┘

                    ┌─────────────────────────────────────────────────────────┐
   OPEN / RESTORE                                                               │
  Customer opens  ──GET /apps/cart-share/<token>──▶ App Proxy ──▶ Remix App     │
                                                    authenticate.public.appProxy│
                                                          Admin GraphQL         │
                                                       metaobjectByHandle       │
                                              expiry check ─▶ self-contained HTML│
                       /cart/clear.js + /cart/add.js  ◀──── browser runs page   │
                       (restore) → address confirm → "Continue to cart" → /cart │
                    └─────────────────────────────────────────────────────────┘
```

**Liquid → JS handoff.** The theme injects `window.SHARE_CART_I18N` + `data-*` attributes and loads
`share-cart.js`, which early-returns when its root is absent (safe to load globally).

---

## 4. Design rationale — why each building block

| Choice | Why |
|---|---|
| **App Proxy** | Lets storefront JS call the app on the shop's **own domain** (`/apps/cart-share/...`). Same-origin, so `/cart.js`, `/cart/add.js`, `/cart/clear.js`, `/cart` all work with no CORS. Shopify signs every request (HMAC) so the app can trust it. |
| **Metaobject (not a custom DB table)** | Native Shopify storage, visible/manageable in Admin (Content → Metaobjects). No extra DB to host for the share payload. The token is the metaobject **handle**, giving O(1) lookup via `metaobjectByHandle`. |
| **Token in URL, data in metaobject** | Keeps **PII (address) out of the URL** — the opaque token is the only thing shared; the address never appears in the link, logs, or referrers. |
| **Cart permalink for Scenario 1** | With no address, Shopify's built-in permalink (`/cart/{variant}:{qty}`) is the simplest, zero-storage share — works on any store. |
| **Self-contained HTML for restore** | The proxy returns plain `text/html` (not `application/liquid`), so the restore page is standalone and runs the Ajax Cart calls itself — **no theme/locale/asset dependency** (this fixed an earlier "Translation missing" failure). |
| **Remix / React Router app template** | First-class `authenticate.public.appProxy` (automatic HMAC verification), Admin GraphQL client, session storage, and CLI tooling. |
| **Render (hosted), not the dev tunnel** | A dev tunnel URL changes on every `shopify app dev` restart → breaks the App Proxy → 404s. Render gives a **stable public URL** with no local machine dependency. |

---

## 5. Scenario 1 — permalink (no backend)

**Enabled when:** Share Cart ON, Include Address OFF. No backend, no App Proxy, no storage.

**Flow** (`assets/share-cart.js`):
1. Click → read cart from `/cart.js`.
2. Build `origin + "/cart/" + variant_id:quantity,... + "?storefront=true"`.
3. Show the link with a Copy button (Clipboard API + `execCommand('copy')` fallback for the theme-editor iframe / `navigator.share` on mobile).
4. Opening the link rebuilds the cart and lands the recipient on the **cart page**.

**Example:** `https://store.com/cart/123456789:2,987654321:1?storefront=true`

> **Why `?storefront=true`** — a bare permalink jumps straight to **checkout**; the suffix lands on the
> **cart page** so the recipient can review (matches "restores the cart contents on the recipient's device").

**Shared:** variant IDs + quantities. **Not shared:** address, name, phone, email, notes.
**Limitation:** permalinks can't carry line item properties (first item only, Base64), selling plans, or
address — use Scenario 2 when that fidelity matters.

---

## 6. Scenario 2 — token URL + Metaobject

**Enabled when:** Share Cart ON, Include Address ON. Requires the deployed app + App Proxy.

**Generate** (`assets/share-cart.js`):
1. Modal collects the delivery address (first/last name, address1, city, province, zip, country, phone). Required: first name, address1, city, zip.
2. Reads `/cart.js`, builds the payload (advanced cart data preserved):
   - per line: `variantId`, `quantity`, `properties` (incl. `_`-prefixed bundle keys), `sellingPlanId`
   - cart-level: `note`, `attributes`
   - `shippingAddress`
3. `POST /apps/cart-share/create` → app creates a Metaobject keyed by a random token → returns `{ ok, token, shareUrl }`.
4. Shows `origin + "/apps/cart-share/" + token`.

**Example payload (theme → app):**
```json
{
  "items": [
    { "variantId": 123456789, "quantity": 2, "properties": { "Engraving": "JD" }, "sellingPlanId": 55 }
  ],
  "note": "Birthday gift",
  "attributes": { "gift_wrap": "yes" },
  "shippingAddress": {
    "firstName": "John", "lastName": "Doe", "address1": "123 Street",
    "city": "Bangalore", "province": "Karnataka", "zip": "560001",
    "country": "India", "phone": "9876543210"
  }
}
```

**Example share URL:** `https://store.com/apps/cart-share/212b6d2ec9759ebd53fea15f`

> **Path note** — App Proxies are served only under `/apps`, `/a`, `/tools`, `/community`. The spec's
> illustrative `/cart-share/{token}` isn't reachable through an App Proxy; `/apps/cart-share/{token}` is the
> correct production path.

**Open / restore** (Remix `$token` route → self-contained HTML):
1. Browser opens `/apps/cart-share/{token}`; the loader does `metaobjectByHandle`, validates expiry, and returns an HTML page with the data embedded.
2. The page **replaces** the cart (`/cart/clear.js` → `/cart/add.js`), restores `note`/`attributes`, shows the **address** for confirmation, and on **Continue to cart** redirects to `/cart`.

---

## 7. Theme implementation

### 7.1 Settings — `config/settings_schema.json`
```json
{ "type": "checkbox", "id": "enable_share_cart", "label": "Enable Share Cart",
  "info": "Show Share Cart button on the cart page", "default": true },
{ "type": "checkbox", "id": "share_cart_include_address", "label": "Include Address in Shared Cart",
  "info": "Share delivery address details along with cart items", "default": false,
  "visible_if": "{{ settings.enable_share_cart }}" }
```

### 7.2 CTA snippet — `snippets/share-cart.liquid`
Renders only when enabled; passes settings to JS via data attributes; rendered from the cart section via `{% render 'share-cart' %}`.
```liquid
{%- if settings.enable_share_cart -%}
  <div class="share-cart" data-share-cart
       data-include-address="{{ settings.share_cart_include_address }}"
       data-proxy-path="/apps/cart-share">
    <button type="button" class="share-cart__cta" data-share-cart-open>Share Cart</button>
  </div>
  {{ 'share-cart.css' | asset_url | stylesheet_tag }}
  <script src="{{ 'share-cart.js' | asset_url }}" defer></script>
{%- endif -%}
```

### 7.3 Storefront logic — `assets/share-cart.js`
```js
var cart = await fetch("/cart.js").then(r => r.json());        // read cart

if (!includeAddress) {                                          // Scenario 1: permalink
  var pairs = cart.items.map(i => i.variant_id + ":" + i.quantity).join(",");
  showResultModal(origin + "/cart/" + pairs + "?storefront=true");
} else {                                                        // Scenario 2: token link
  var payload = { items: toItems(cart), note, attributes, shippingAddress: address };
  var data = await fetch(proxyPath + "/create", { method:"POST", body: JSON.stringify(payload) })
               .then(r => r.json());
  showResultModal(origin + "/apps/cart-share/" + data.token);
}
```
`toItems()` keeps **all** line item `properties` (including `_`-prefixed bundle keys) and the `sellingPlanId`,
so properties / bundles / subscriptions survive the round trip.

---

## 8. App implementation (Remix + Metaobjects)

### 8.1 Metaobject definition — type `share_cart`
Created once in Admin → Settings → Custom data → Metaobjects (merchant-owned).

| Field key | Type |
|---|---|
| `token` | `single_line_text_field` |
| `cart_data` | `json` |
| `address_data` | `json` |
| `expiry_date` | `date_time` |

The **handle == token**, so lookups use `metaobjectByHandle`.
> Declaring it under `[metaobjects.app.*]` in `shopify.app.toml` would create a *separate* app-owned type
> `app--<id>--share_cart` that the code does **not** use — so it's intentionally left out of the toml.

### 8.2 Create route — `app/routes/apps.cart-share.create.jsx` (POST)
```js
import { randomBytes } from "node:crypto";
import { authenticate } from "../shopify.server";

const CREATE_SHARE_CART = `#graphql
  mutation CreateShareCart($metaobject: MetaobjectCreateInput!) {
    metaobjectCreate(metaobject: $metaobject) {
      metaobject { id handle type }
      userErrors { field message code }
    }
  }`;

export const action = async ({ request }) => {
  const { admin } = await authenticate.public.appProxy(request);          // 1) HMAC verify
  if (!admin) return json({ ok: false, error: "App is not installed." }, { status: 403 });

  const payload = await request.json();                                   // 2) accept both shapes
  const items = payload?.cart_data?.items ?? payload?.items;
  if (!Array.isArray(items) || items.length === 0)
    return json({ ok: false, error: "Cart is empty (no items)." }, { status: 422 });
  const addressData = payload?.address_data ?? payload?.shippingAddress ?? {};
  const cartData = { items, note: payload?.note ?? "", attributes: payload?.attributes ?? {} };

  const token = randomBytes(12).toString("hex");                          // 3) token = handle
  const expiresAt = new Date(Date.now() + 7 * 864e5).toISOString();       //    7-day TTL

  const res = await admin.graphql(CREATE_SHARE_CART, { variables: { metaobject: {  // 4) create
    type: "share_cart", handle: token,
    fields: [
      { key: "token",        value: token },
      { key: "cart_data",    value: JSON.stringify(cartData) },
      { key: "address_data", value: JSON.stringify(addressData) },
      { key: "expiry_date",  value: expiresAt },
    ],
  }}});
  const errs = (await res.json())?.data?.metaobjectCreate?.userErrors ?? [];
  if (errs.length) return json({ ok: false, error: errs[0].message }, { status: 422 });

  return json({ ok: true, token, shareUrl: `/apps/cart-share/${token}`, expiresAt });  // 5)
};
export const loader = () => json({ ok: false, error: "Use POST." }, { status: 405 });
```

### 8.3 Open / restore route — `app/routes/apps.cart-share.$token.jsx` (GET)
```js
const GET_SHARE_CART = `#graphql
  query GetShareCart($handle: MetaobjectHandleInput!) {
    metaobjectByHandle(handle: $handle) {
      cartData:    field(key: "cart_data")    { value }
      addressData: field(key: "address_data") { value }
      expiryDate:  field(key: "expiry_date")  { value }
    }
  }`;

export const loader = async ({ request, params }) => {
  const { admin } = await authenticate.public.appProxy(request);          // HMAC verify
  const mo = (await (await admin.graphql(GET_SHARE_CART, {
    variables: { handle: { type: "share_cart", handle: params.token } } })).json())
    .data?.metaobjectByHandle;

  if (!mo)                                       return messagePage("This share link is not valid", 404);
  if (Date.parse(mo.expiryDate.value) <= Date.now())
                                                 return messagePage("This share link has expired", 410);
  // → returns a self-contained text/html page that restores the cart + confirms the address
};
```
**The returned page (browser-side) logic:**
- Normalises items to the `/cart/add.js` shape, **preserving `properties` and `selling_plan`** (bundles/subscriptions).
- **Replace vs merge:** if `cart_data.replace !== false`, calls `/cart/clear.js` first (replace); otherwise merges. Default = **replace**.
- **Per-item fallback:** `/cart/add.js` is *atomic* — if any line is unavailable Shopify adds **none** (422). The page adds all at once, and on failure retries **one item at a time** so available items still land. Messages: "Some items were unavailable; added the rest" / "None available".
- Renders the **delivery address** + a **"Continue to cart"** button → `/cart`.

### 8.4 Authentication — `authenticate.public.appProxy`
We do **not** hand-roll HMAC. `authenticate.public.appProxy(request)`:
- Validates the **HMAC-SHA256 `signature`** Shopify adds to every proxied request (throws 401 if bad).
- Returns `{ admin, session, storefront, liquid }`. `admin` is the Admin GraphQL client; it is `undefined` if the shop hasn't installed the app (guarded with 403 / message page).

### 8.5 Response Content-Type
- `create` → **`application/json`** (returned to the AJAX caller as-is).
- `$token` → **`text/html`** (standalone page). Intentionally **not** `application/liquid` (which would render through the theme and fail if the live theme lacks our keys/assets).

---

## 9. App Proxy configuration

`shopify.app.toml`:
```toml
[access_scopes]
scopes = "write_app_proxy,write_products,write_metaobjects,write_metaobject_definitions,read_metaobjects"

[app_proxy]
url     = "https://<your-app>.onrender.com/apps/cart-share"
subpath = "cart-share"
prefix  = "apps"
```

**Rules that matter (learned the hard way):**
- `write_app_proxy` is required to configure the proxy; `write_metaobjects` (includes read) + `read_metaobjects` for the metaobject calls.
- Shopify **strips** `prefix`+`subpath` (`/apps/cart-share`) and **appends the remainder** to the proxy `url`. So `url` must **end in `/apps/cart-share`** for the forwarded path to match the `apps.cart-share.*` route files:
  - `/apps/cart-share/create`  → `{url}/create`  → `…/apps/cart-share/create`
  - `/apps/cart-share/<token>` → `{url}/<token>` → `…/apps/cart-share/<token>`
- Use an **absolute** `url`. A relative one drops the path → forwarded to `{app}/create` → 404.
- **Changing `prefix`/`subpath` only applies to NEW installs** → after changing it you must **uninstall and reinstall** the app on the store.

---

## 10. Security & PII

- **No PII in the URL** — only the opaque 128-bit token (the metaobject handle). Name/phone/address never appear in the link.
  - ✅ Correct: `/apps/cart-share/212b6d2ec9759ebd53fea15f`
  - ❌ Wrong: `/apps/cart-share?name=john&phone=9999999999`
- **Address stored server-side** in the Metaobject, not the URL.
- **Request authenticity** — every proxied request carries Shopify's HMAC `signature`, verified by `authenticate.public.appProxy` (401 on forgery).
- **Transport** — HTTPS end to end (Shopify proxy → Render).
- **Expiry** — 7-day TTL; the `$token` loader rejects expired tokens.
- **Optional hardening:** `address_data` is currently stored as plaintext JSON in the Metaobject (readable in Admin). For stricter PII-at-rest, **AES-256 encrypt** `address_data` in `create` and decrypt in `$token`.

---

## 11. Edge cases & how they're handled

| Case | Handling |
|---|---|
| **Invalid token** | `metaobjectByHandle` null → "This share link is not valid" (404). |
| **Expired link** | `expiry_date` ≤ now → "This share link has expired" (410). Default TTL 7 days. |
| **App not installed** | `admin` undefined → 403 (create) / message page (open). |
| **Empty cart** | Theme blocks with "Your cart is empty"; create returns 422. |
| **Out-of-stock / unavailable item** | Atomic add fails → per-item fallback adds the rest; partial / "none available" messaging. |
| **Line item properties** | Captured + restored via `add.js` `properties`. |
| **Bundles** | Bundle linkage `_`-prefixed properties are kept (theme no longer strips them) and restored. |
| **Subscriptions** | `sellingPlanId` → `add.js` `selling_plan`. |
| **Cart note / attributes** | Restored via `/cart/update.js`. |
| **Replace vs merge** | `cart_data.replace` flag (default = replace via `/cart/clear.js`). |
| **PII safety** | Address in metaobject; only the token in the URL. |
| **Plus vs Non-Plus** | Only standard APIs (cart permalink, Ajax Cart, metaobjects, app proxy) — no Plus-only features. |

---

## 12. Deployment (Render)

**Why Render** (not the dev tunnel): `shopify app dev` issues a temporary Cloudflare tunnel that changes
on every restart → the App Proxy URL goes stale → storefront `/apps/cart-share/*` 404s, and the local
machine must stay running. Render gives a **stable public URL**.

**Workflow:**
```
local commit → git push → GitHub → Render auto-deploy → https://<your-app>.onrender.com
                                  → shopify app deploy (pushes [app_proxy] + scopes, releases a version)
                                  → install / reinstall the app on the store
```

**Render Web Service:** Node/Docker; start runs `prisma migrate deploy` then the app server.

**Environment variables** — set in **Render → Environment** (and in a local **gitignored `.env`** for dev):

| Variable | Purpose | Value |
|---|---|---|
| `SHOPIFY_API_KEY` | App **client ID** (Partners → app → Client credentials). Also the `client_id` in `shopify.app.toml`. | `<your client id>` |
| `SHOPIFY_API_SECRET` | App **client secret** — used to verify the App Proxy HMAC signature. | `<your client secret>` 🔒 **secret** |
| `SCOPES` | Access scopes (must match `shopify.app.toml`). | `read_metaobjects,write_app_proxy,write_metaobject_definitions,write_metaobjects,write_products` |
| `SHOPIFY_APP_URL` | The app's public URL. | `https://<your-app>.onrender.com` |
| `DATABASE_URL` | Prisma session store (Postgres in prod — see §15). | `postgres://…` |
| `NODE_ENV` | Runtime mode. | `production` |

> 🔒 **Never commit real secret values** to this doc, the repo, or `shopify.app.toml`. `SHOPIFY_API_SECRET`
> must live **only** in Render's Environment settings and a **gitignored `.env`**. `SHOPIFY_API_KEY` and
> `SCOPES` are not secret (the key is public during OAuth), but keep the **secret** out of version control.
> If the secret is ever exposed (pasted into a file, chat, screenshot, or commit), **rotate it** in
> Partners → app → Client credentials and update only the Render env var.

**Local dev (alternative):** `shopify app dev` → temporary tunnel; the CLI auto-points the proxy to it for
that session. Each restart = new tunnel (re-sync needed).

---

## 13. Development journey — issues we hit & fixes

A record of the real problems encountered and how each was resolved (useful for the next person):

| Symptom | Root cause | Fix |
|---|---|---|
| `"items array is required"` 422 on create | Theme sent `{items, shippingAddress}` but the route only read `cart_data.items` | Create route accepts **both** payload shapes |
| `404 "No route matches /create"` | App Proxy `url` was relative / didn't end in `/apps/cart-share`; Shopify strips the subpath | Set `url` to an **absolute** `…/apps/cart-share` |
| `POST …/create 404 (Not Found)` after uninstalling old app | App Proxy subpath only binds on **new install** | **Uninstall + reinstall** the Remix app |
| `"Unexpected end of JSON input"` | Proxy hit a backend that returned empty (dead tunnel / not bound) | Bind proxy to a live host; verify with `…/apps/cart-share/test` |
| Two apps both claiming `apps/cart-share` | Old Express "App Proxy" app still installed | Uninstall the old app; let the Remix app own the subpath |
| `"Translation missing"` on the restore page | Landing used `application/liquid` + theme `t`/`asset_url`; live theme lacked the keys/asset | Serve a **self-contained `text/html`** page with strings inlined |
| Address showed "India" for a US address | Country was hardcoded in the theme | Added a **Country** field to the modal |
| "None of the shared items are available" in incognito | Store is **password-protected** → `/cart/add.js` blocked without the password session | Enter the store password first (or disable protection for testing) |
| Tunnel URL changing every dev run → recurring 404 | `shopify app dev` rotates the tunnel | Deploy to **Render** for a stable URL |
| Bundles lost on restore | Theme stripped `_`-prefixed properties | Keep **all** properties in `toItems()` |
| One OOS item failed the whole restore | `/cart/add.js` is atomic (422 adds none) | **Per-item fallback** |
| 403 after Render restart | SQLite session DB wiped (ephemeral disk) → offline token lost | Use **Postgres** for sessions (see §15) |

---

## 14. Testing / QA checklist

- [ ] CTA visibility honours **Enable Share Cart** (off → no CTA, no JS).
- [ ] **Include Address** is hidden in the editor unless Share Cart is enabled.
- [ ] **S1** — address OFF → `/cart/{v}:{q},…?storefront=true`; Copy works; opening lands on the cart page with items.
- [ ] **S2** — address ON → fill form → Generate link → `/apps/cart-share/{token}`.
- [ ] A new entry appears in **Content → Metaobjects → Share cart** (token, cart_data, address_data, expiry).
- [ ] Opening the token URL restores the cart, shows the address, **Continue to cart** → `/cart`.
- [ ] **Invalid** token → "This share link is not valid".
- [ ] **Expired** token (or short TTL) → "This share link has expired".
- [ ] **Empty cart** → blocked with a message.
- [ ] **Line item properties** preserved after restore.
- [ ] **Bundle product** linkage preserved.
- [ ] **Subscription / selling plan** preserved.
- [ ] **Out-of-stock** shared item → others restore + notice.
- [ ] **Replace vs merge** behaves as configured.
- [ ] **Incognito** (with store password entered) restores correctly.
- [ ] **Mobile** + multi-product + multi-quantity.
- [ ] Works on **Plus and Non-Plus** (no plan-gated APIs used).

---

## 15. Known production notes

- **Session store (important):** the app template uses **SQLite** (`prisma/schema.prisma`, `file:dev.sqlite`).
  Render's filesystem is **ephemeral**, so the session DB + offline token are lost on every restart/deploy →
  `appProxy` then returns `admin: undefined` → Generate Link fails with **403** until the app is re-opened in
  admin. **Fix:** switch the Prisma provider to **PostgreSQL** with a persistent `DATABASE_URL`.
- **Free instance sleep:** a free Render instance sleeps when idle → cold start can exceed the App Proxy
  timeout (empty response). Use a **paid instance** (or a keep-warm pinger).
- **Expiry cleanup:** Shopify doesn't auto-delete metaobjects; the loader rejects expired tokens, but you
  may add a scheduled `metaobjectDelete` sweep for stale entries.
- **Address encryption:** see §10 — optional AES-256 of `address_data` for PII-at-rest.
- **Rate limiting:** consider rate-limiting `/create` to blunt token-spam abuse.

---

## 16. Reference documentation

**App proxies**
- About app proxies — https://shopify.dev/docs/apps/build/online-store/app-proxies
- Authenticate app proxy requests (HMAC) — https://shopify.dev/docs/apps/build/online-store/app-proxies/authenticate-app-proxies
- App configuration (`[app_proxy]`, scopes) — https://shopify.dev/docs/apps/build/cli-for-apps/app-configuration

**Remix / React Router app library**
- `authenticate.public.appProxy` — https://shopify.dev/docs/api/shopify-app-remix/latest/authenticate/public/app-proxy
- App proxy components (`AppProxyForm`, `AppProxyLink`) — https://shopify.dev/docs/api/shopify-app-remix/latest/app-proxy-components

**Admin GraphQL — metaobjects**
- Metaobjects overview — https://shopify.dev/docs/apps/build/custom-data/metaobjects
- `metaobjectCreate` — https://shopify.dev/docs/api/admin-graphql/latest/mutations/metaobjectCreate
- `metaobjectByHandle` — https://shopify.dev/docs/api/admin-graphql/latest/queries/metaobjectByHandle

**Storefront cart**
- Ajax Cart API (`/cart.js`, `/cart/add.js`, `/cart/clear.js`, `/cart/update.js`) — https://shopify.dev/docs/api/ajax/reference/cart
- Cart permalinks — https://help.shopify.com/en/manual/products/details/checkout-link

---

## 17. File map

### App — `share-cart-app`
| File | Role |
|---|---|
| `shopify.app.toml` | App proxy config, scopes, app URL |
| `app/routes/apps.cart-share.create.jsx` | POST → create metaobject, return share URL |
| `app/routes/apps.cart-share.$token.jsx` | GET → look up by token, validate expiry, restore page |
| `app/shopify.server.js` | `shopifyApp()` setup; exports `authenticate`, etc. |
| `prisma/schema.prisma` | Session store (SQLite → **Postgres** for prod) |

### Theme — `R&D store`
| File | Role |
|---|---|
| `assets/share-cart.js` | Storefront Scenario 1 / 2 logic |
| `snippets/share-cart.liquid` | CTA + injected i18n |
| `snippets/share-cart-modal.liquid` | Address modal markup (alternate modal variant) |
| `config/settings_schema.json` | `enable_share_cart` + `share_cart_include_address` |
| `locales/en.default.json` | `share_cart.*` strings |

---

## Final outcome

- **Scenario 1:** Shopify cart permalink (`?storefront=true` → cart page). No backend.
- **Scenario 2:** token-based sharing with delivery address via **App Proxy + Remix app + Metaobjects**,
  hosted on **Render**.

The feature delivers secure cart sharing, optional address sharing, cart restoration (with properties,
bundles, subscriptions, note/attributes), token validation, expiry management, and graceful error handling —
on both **Shopify Plus and Non-Plus** stores.
