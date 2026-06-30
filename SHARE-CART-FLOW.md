# Share Cart — How the Flow Works

> A clear, end-to-end walkthrough of the **Share Cart** feature: what a merchant
> configures, what happens when a customer clicks **Share Cart**, and how a recipient's
> cart is restored. Pairs with the full design in `SHARE-CART-IMPLEMENTATION.md`.
>
> **Status:** verified by unit tests (`tests/share-cart.test.js`, 16 tests, all green).

---

## 1. The idea in one picture

```
Customer clicks "Share Cart"
            │
            ▼
   Is "Include address" ON?
            │
   ┌────────┴─────────┐
   │ NO               │ YES
   ▼                  ▼
SCENARIO 1         SCENARIO 2
(permalink)        (token link + address)
   │                  │
   ▼                  ▼
/cart/123:2,456:1   Store cart + address in a Metaobject
?storefront=true    → generate token
   │                  → /apps/cart-share/abc123xyz
   │                  │
   ▼                  ▼
Recipient opens     Recipient opens link
link → cart page    → App reads token → restores cart
with items          → shows address → Continue to cart
```

The address toggle is the **only** thing that decides which path runs. Everything else
(reading the cart, building/sharing a link, restoring) follows from it.

---

## 2. What the merchant configures

Theme Customizer → **Theme settings → Share Cart** (`config/settings_schema.json`):

| Setting | id | Effect |
|---|---|---|
| **Enable Share Cart** | `enable_share_cart` | Master switch. **OFF → no button, no markup, no JS** on the storefront. |
| **Include Address in Shared Cart** | `share_cart_include_address` | Shown only when Share Cart is enabled. **ON → Scenario 2** (token + address). **OFF → Scenario 1** (plain permalink). |

The snippet hands this to the browser as a data attribute; `share-cart.js` branches on
`root.dataset.includeAddress === "true"`.

---

## 3. Where the button lives (theme wiring)

```
sections/annabelle-cart.liquid
   └─ {% render 'share-cart' %}          (near the checkout button, line 439)
        └─ snippets/share-cart.liquid    (only renders if enable_share_cart)
             ├─ <button data-share-cart-open> … </button>
             ├─ window.SHARE_CART_I18N = { …localized strings… }   ← injected
             ├─ share-cart.css
             └─ share-cart.js             ← all the logic
```

- The button label and **every** user-facing string come from locale keys under
  `share_cart.*` (`locales/en.default.json`), injected once as `window.SHARE_CART_I18N`.
- `share-cart.js` early-returns if no `[data-share-cart]` root is present, so it is safe
  to load anywhere.

---

## 4. Scenario 1 — Permalink (address OFF)

**No backend. No storage. Works on any store.**

```
Click ─▶ GET /cart.js ─▶ build permalink ─▶ show modal with Copy/Share
                                                      │
Recipient opens:  https://store.com/cart/111:2,222:1?storefront=true
                                                      │
                                                      ▼
                              Shopify rebuilds the cart and lands the
                              recipient on the CART PAGE (not checkout)
```

**Steps (`assets/share-cart.js`):**
1. Read the live cart from `/cart.js`.
2. If empty → show "Your cart is empty." and stop.
3. Build `origin + "/cart/" + variant_id:quantity,… + "?storefront=true"`.
4. Show the link in a modal with a **Copy** button (Clipboard API, with
   `navigator.share` on mobile and an `execCommand` fallback).

**Why `?storefront=true`** — a bare permalink jumps straight to **checkout**; the suffix
lands the recipient on the **cart page** so they can review first.

**Shared:** variant IDs + quantities.
**Not shared:** address, notes, line-item properties, selling plans (a hard permalink
limit — use Scenario 2 when those matter).

---

## 5. Scenario 2 — Token link + address (address ON)

This is the flow from your sketch, end to end. It needs the deployed **App Proxy + Remix
app + Metaobjects** (the `share-cart-app` repo — see §8).

### 5a. Create the share link

```
Customer
   │  clicks "Share Cart"
   ▼
Address modal  (first name, address1, city, zip = required;
   │            last name, province, country, phone = optional)
   ▼
GET /cart.js  ─ build payload (items + properties + sellingPlanId + note + attributes + address)
   │
   ▼
POST /apps/cart-share/create ──▶ App Proxy ──▶ Remix app
                                                  │  HMAC verified by Shopify
                                                  ▼
                                   Store cart + address in a Metaobject
                                   (type "share_cart", handle = token)
                                                  │
                                                  ▼
                                   Generate token + 7-day expiry
                                                  │
          { ok, token, shareUrl } ◀──────────────┘
   │
   ▼
Show:  https://store.com/apps/cart-share/abc123xyz
```

**Payload the theme sends:**
```json
{
  "items": [
    { "variantId": 111, "quantity": 2,
      "properties": { "Engraving": "JD", "_bundle_id": "B1" },
      "sellingPlanId": 55 },
    { "variantId": 222, "quantity": 1 }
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
- All line-item `properties` (including `_`-prefixed **bundle** keys) and `sellingPlanId`
  are kept, so bundles and subscriptions survive the round trip.
- Only **non-empty, trimmed** address fields are sent — no empty PII keys.

### 5b. Recipient opens the link / restore

```
Recipient opens  https://store.com/apps/cart-share/abc123xyz
   │
   ▼
GET /apps/cart-share/<token> ──▶ App Proxy ──▶ Remix app ($token route)
                                                  │  HMAC verified
                                                  ▼
                                   metaobjectByHandle(token)
                                                  │
                            ┌─────────────────────┼─────────────────────┐
                            ▼                      ▼                     ▼
                       not found             expired (>7d)          valid
                       → 404 page            → 410 page             → restore page
                                                                       │
   Browser runs the returned self-contained HTML page:                 │
     /cart/clear.js  →  /cart/add.js  →  /cart/update.js  ◀────────────┘
     (replace cart, restore note/attributes)
       │
       ▼
   Show the delivery ADDRESS for confirmation
       │
       ▼
   "Continue to cart" → /cart
```

**Key behaviours of the restore page:**
- **Replace, not merge** (default): clears the cart first, then adds the shared items.
- **Per-item fallback:** `/cart/add.js` is atomic (one unavailable line → all fail). On a
  `422` it retries item-by-item so available items still land, with a "some unavailable"
  notice.
- **PII safety:** only the opaque token is ever in the URL — the address is read from the
  Metaobject server-side and shown only on the restore page.

---

## 6. Token & address lifecycle (your flow, precisely)

| Step | Where it happens | Result |
|---|---|---|
| Customer clicks Share Cart | Theme (`share-cart.js`) | Address modal opens |
| Collect address + read cart | Theme | Payload built |
| **Store address in Metaobject** | App `create` route | Metaobject `share_cart` created |
| **Generate token** | App `create` route | `token` = metaobject handle |
| Return share URL | App → Theme | `…/apps/cart-share/abc123xyz` |
| Recipient opens link | App `$token` route | Token looked up |
| **App retrieves address using token** | `metaobjectByHandle` | Cart restored + address shown |

Token = the Metaobject **handle**, so lookup is a direct O(1) `metaobjectByHandle` — no
search, no separate database.

---

## 7. Edge cases (and how each is handled)

| Case | Handling |
|---|---|
| Share Cart disabled | No button, no markup, no JS rendered. |
| Empty cart | Theme blocks with "Your cart is empty." (both scenarios). |
| Invalid token | `metaobjectByHandle` null → **404** "This share link is not valid". |
| Expired link | `expiry_date` ≤ now → **410** "This share link has expired" (7-day TTL). |
| App not installed | `admin` undefined → 403 (create) / message page (open). |
| Out-of-stock item | Atomic add fails → per-item fallback adds the rest + notice. |
| Line-item properties / bundles | Kept in payload, restored via `add.js properties`. |
| Subscriptions | `sellingPlanId` → `add.js selling_plan`. |
| Note / attributes | Restored via `/cart/update.js`. |
| PII in URL | Never — only the opaque token; address lives in the Metaobject. |
| Plus vs non-Plus | Only standard APIs used (permalink, Ajax Cart, Metaobjects, App Proxy). |

---

## 8. Pieces & where they live

| Piece | Location |
|---|---|
| **Theme** — button, modal, settings, i18n | This repo: `snippets/share-cart.liquid`, `assets/share-cart.js`, `assets/share-cart.css`, `config/settings_schema.json`, `locales/en.default.json` (`share_cart.*`) |
| **App** — proxy routes, Admin GraphQL, Metaobject storage | Separate repo `share-cart-app`: `app/routes/apps.cart-share.create.jsx`, `app/routes/apps.cart-share.$token.jsx` |
| **Storage** | Shopify **Metaobject** type `share_cart` (`token`, `cart_data`, `address_data`, `expiry_date`) |
| **Host** | Render web service (stable public URL) behind the App Proxy at `/apps/cart-share` |

> The theme is **backend-agnostic** — it only ever calls `/apps/cart-share/*`, so the
> backend can change without touching any theme file.

---

## 9. What was implemented & verified this session

**Fixes applied to the theme:**
1. **Required fields corrected** — the address modal now marks **first name, address1,
   city, zip** as required (matching the spec and the `required_fields` locale string).
   City and ZIP were previously optional.
2. **Full localization wired** — every user-facing string now comes from `share_cart.*`
   locale keys via an injected `window.SHARE_CART_I18N`, with English fallbacks so
   behaviour is unchanged if the global is ever missing. The button label is now
   `{{ 'share_cart.button' | t }}`.

**Tests added — `tests/share-cart.test.js` (16 tests, all green):**
The suite loads the **real** `assets/share-cart.js` in jsdom and drives it end to end:

- bootstrap: safe no-op without a root; single open handler (no double-bind)
- Scenario 1: reads `/cart.js`, builds `/cart/{v}:{q},…?storefront=true`, no backend call,
  empty-cart blocked, Copy works
- Scenario 2: opens address modal after reading the cart; **required = first name,
  address1, city, zip**; POSTs full payload (items + properties + `_bundle` keys +
  `sellingPlanId` + note + attributes + address); shows the token link; trims/drops empty
  address fields; surfaces backend errors; empty-cart blocked
- i18n: uses injected strings when present, falls back to English when absent

### Run the tests
```bash
cd tests && npm install      # installs jest + jest-environment-jsdom
npx jest                     # all suites (69 tests)
npx jest share-cart          # Share Cart only (16 tests)
npx jest -t "Scenario 2"     # a single group by name
```

> Note: the **backend** routes (create/restore, expiry, replace-vs-merge, per-item
> fallback) live in the separate `share-cart-app` repo and are validated against the live
> Render service per the QA checklist in `SHARE-CART-IMPLEMENTATION.md` §14 — they are not
> unit-tested from this theme repo.

---

## 10. Quick reference

```
Setting OFF ............... no Share Cart at all
Address OFF (Scenario 1) .. /cart/{variant}:{qty},…?storefront=true   (no backend)
Address ON  (Scenario 2) .. /apps/cart-share/<token>                  (App Proxy + Metaobject)

Create:  POST /apps/cart-share/create   → { ok, token, shareUrl }
Open:    GET  /apps/cart-share/<token>  → restore page (or 404 / 410)
Token = Metaobject handle · 7-day expiry · address never in the URL
```
