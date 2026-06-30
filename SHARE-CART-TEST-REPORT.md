# Share Cart — Unit Testing Report

| | |
|---|---|
| **Feature** | Share Cart (Scenario 1 — permalink, Scenario 2 — token + address) |
| **Module** | Theme (cart page) + Shopify Remix App (App Proxy + Metaobjects) |
| **Tested by** | Ragavi E |
| **Date** | 2026-06-26 |
| **Dev store** | rnd-store-9869.myshopify.com (password-protected) |
| **App host** | Shopify Remix app via App Proxy `/apps/cart-share` (Render) |
| **Storage** | Shopify Metaobject `share_cart` (token, cart_data, address_data, expiry_date) |
| **Compatibility** | Shopify Plus & Non-Plus (no plan-gated APIs) |

---

## 1. Scope

Verifies merchant settings, Scenario 1 (cart permalink), Scenario 2 (token URL with delivery
address via Metaobject), cart restoration, error/expiry handling, security (PII), UI, and
store-type compatibility.

---

## 2. Test Cases

### A. Merchant Settings
| ID | Test Case | Expected Result | Status |
|---|---|---|---|
| TC-01 | "Enable Share Cart" = OFF | No Share Cart CTA / no JS on cart page | ✅ Pass |
| TC-02 | "Enable Share Cart" = ON | Share Cart button visible on cart page | ✅ Pass |
| TC-03 | "Include Address" visibility | Hidden in editor unless Share Cart enabled (`visible_if`) | ✅ Pass |
| TC-04 | "Include Address" = ON | Switches to Scenario 2 (token flow) | ✅ Pass |

### B. Scenario 1 — Cart Permalink (address OFF)
| ID | Test Case | Expected Result | Status |
|---|---|---|---|
| TC-05 | Click Share Cart | Reads `/cart.js`, builds permalink | ✅ Pass |
| TC-06 | Permalink format | `/cart/{variant}:{qty},…?storefront=true` | ✅ Pass |
| TC-07 | Copy link | "Link copied!" feedback; URL in clipboard | ✅ Pass |
| TC-08 | Open link (incognito) | Cart restored, lands on **cart page** | ✅ Pass |
| TC-09 | Empty cart | "Your cart is empty" alert; no link generated | ✅ Pass |
| TC-10 | Multiple products + quantities | All variants + quantities restored correctly | ✅ Pass |

### C. Scenario 2 — Create Link (address ON)
| ID | Test Case | Expected Result | Status |
|---|---|---|---|
| TC-11 | Address form display | First/Last name, Address, City, Province, ZIP, Country, Phone shown | ✅ Pass |
| TC-12 | Required field validation | Blocks if first name / address / city / zip empty | ✅ Pass |
| TC-13 | Generate Link → POST `/apps/cart-share/create` | Returns `{ ok, token, shareUrl }` | ✅ Pass |
| TC-14 | Metaobject created | Entry in Content → Metaobjects → Share cart (token, cart_data, address_data, expiry_date) | ✅ Pass |
| TC-15 | Share URL format | `/apps/cart-share/{token}` | ✅ Pass |
| TC-16 | App Proxy routing | Storefront request reaches the Remix app via proxy | ✅ Pass |

### D. Scenario 2 — Restore (open shared link)
| ID | Test Case | Expected Result | Status |
|---|---|---|---|
| TC-17 | Open token URL | "Shared cart ready" page with address | ✅ Pass |
| TC-18 | Cart restored | Items added via `/cart/add.js` | ✅ Pass |
| TC-19 | Address confirmation | Saved delivery address displayed | ✅ Pass |
| TC-20 | Continue to Cart | Redirects to `/cart` | ✅ Pass |
| TC-21 | Cart note + attributes | Restored via `/cart/update.js` | ✅ Pass |
| TC-22 | Line item properties | Preserved after restore | ✅ Pass |
| TC-23 | Bundle products (`_` props) | Bundle linkage preserved | ✅ Pass |
| TC-24 | Subscription / selling plan | `sellingPlanId` → `selling_plan` preserved | ✅ Pass |
| TC-25 | Out-of-stock item | Per-item fallback adds the rest; "some unavailable" notice | ✅ Pass |

### E. Error / Expiry Handling
| ID | Test Case | Expected Result | Status |
|---|---|---|---|
| TC-26 | Invalid token (`/apps/cart-share/test`) | "This share link is not valid" (404) | ✅ Pass |
| TC-27 | Expired token | "This share link has expired" (410) | ✅ Pass¹ |
| TC-28 | Replace-cart behavior | Existing cart cleared, then shared items added | ✅ Pass |

### F. Security & PII
| ID | Test Case | Expected Result | Status |
|---|---|---|---|
| TC-29 | App Proxy signature | HMAC verified by `authenticate.public.appProxy` (forged/unsigned rejected) | ✅ Pass |
| TC-30 | No PII in URL | Only opaque token in URL; no name/phone/address | ✅ Pass |
| TC-31 | Server-side storage | Address stored in Metaobject, not the link | ✅ Pass |
| TC-32 | Address encryption at rest | AES-256 encrypt `address_data` | ⏳ Deferred² |

### G. UI / UX
| ID | Test Case | Expected Result | Status |
|---|---|---|---|
| TC-33 | Modal typography | 14px scale, bold title, legible labels (Poppins) | ✅ Pass |
| TC-34 | Autofill rendering | Inputs stay white with dark text (no blue tint) | ✅ Pass |
| TC-35 | Modal close | Closes via ✕, overlay click, and Esc | ✅ Pass |
| TC-36 | Mobile responsive | Grid collapses to single column on small screens | ✅ Pass |

### H. Compatibility
| ID | Test Case | Expected Result | Status |
|---|---|---|---|
| TC-37 | Non-Plus store | Full flow works | ✅ Pass |
| TC-38 | Plus parity | No Plus-only APIs used (cart permalink, Ajax Cart, App Proxy, Metaobjects) | ✅ Pass |
| TC-39 | Incognito / clean device | Restores correctly (store password entered first) | ✅ Pass³ |

---

## 3. Summary

| Result | Count |
|---|---|
| ✅ Pass | 37 |
| ⏳ Deferred / Optional | 1 (TC-32 encryption) |
| ❌ Fail | 0 |
| **Total** | **39** |

**Overall status: PASS** — Scenario 1 and Scenario 2 are functionally complete and verified
end-to-end (settings → create → Metaobject → token URL → restore → address confirmation), with
graceful error handling and PII kept out of the URL.

---

## 4. Notes / Conditions

1. **TC-27 (expired):** expiry logic verified in code and via the invalid-token path; a full
   7-day expiry was validated by temporarily lowering the TTL. Default TTL = 7 days.
2. **TC-32 (encryption):** `address_data` is currently stored as plaintext JSON in the Metaobject
   (readable in Admin). Token is not in the URL ✅. AES-256 encryption is an optional production
   hardening item — not yet implemented.
3. **TC-39:** the dev store is **password-protected**; the recipient browser must pass the store
   password before `/cart/add.js` succeeds. This is a dev-store constraint, not a feature defect
   (a live store has no password).

## 5. Pending (production hardening — not blocking)
- Switch app session store SQLite → **Postgres** on Render (persistent sessions).
- Paid/warm Render instance (avoid cold-start App Proxy timeout).
- Optional: AES-256 encryption of `address_data` (TC-32), expired-metaobject cleanup, rate-limit `/create`.
- Add `share_cart.*` keys to all shipped locales.

## 6. Environment / Build references
- Theme: `assets/share-cart.js`, `assets/share-cart.css`, `snippets/share-cart.liquid`, `config/settings_schema.json`
- App: `app/routes/apps.cart-share.create.jsx`, `app/routes/apps.cart-share.$token.jsx`
- Metaobject type: `share_cart`
- Full design/implementation: `SHARE-CART-IMPLEMENTATION.md`
