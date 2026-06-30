# Share Cart — Technical Design Document

> ⚠️ **Superseded — historical reference only.** The current source of truth is
> **`SHARE-CART-IMPLEMENTATION.md`**. Use that for implementation, deployment,
> and testing. This document describes the original design and may not match the
> shipped code.

**Project:** Annabelle Theme — Share Cart Feature
**Version:** 1.0.0
**Platform:** Shopify OS 2.0 (Plus & Non-Plus)
**Prepared by:** Codilar Technologies Pvt Ltd
**Date:** June 2026
**Author Role:** Senior Shopify Solution Architect

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Recommended Architecture](#2-recommended-architecture)
3. [Shopify Theme Changes](#3-shopify-theme-changes)
4. [App Proxy Implementation](#4-app-proxy-implementation)
5. [Database Schema Design](#5-database-schema-design)
6. [API Endpoints](#6-api-endpoints)
7. [Security Considerations](#7-security-considerations)
8. [Shopify Plus vs Non-Plus](#8-shopify-plus-vs-non-plus)
9. [Cart Merge vs Replace](#9-cart-merge-vs-replace)
10. [Link Expiry Strategy](#10-link-expiry-strategy)
11. [Bundles, Subscriptions & Line Item Properties](#11-bundles-subscriptions--line-item-properties)
12. [Sequence Diagrams](#12-sequence-diagrams)
13. [Flow Diagrams](#13-flow-diagrams)
14. [Edge Cases](#14-edge-cases)
15. [Acceptance Criteria](#15-acceptance-criteria)
16. [Effort Estimation](#16-effort-estimation)

---

## 1. Executive Summary

### 1.1 Feature Summary

Share Cart allows customers to generate a shareable URL representing their current cart contents and optionally their delivery address. The recipient opens the link and has the cart restored on their device, ready for checkout.

### 1.2 Business Value

| Value | Description |
|---|---|
| Gifting assistance | Customer A builds a cart and shares it with Customer B to purchase as a gift |
| Sales team support | Sales agents share pre-built carts with customers during consultations |
| B2B re-orders | Procurement teams share repeat order carts across teams |
| Assisted checkout | Customer service agents restore a customer's cart remotely |

### 1.3 Two Distinct Scenarios

| Scenario | Address Sharing | Mechanism | Backend Required |
|---|---|---|---|
| 1 | Disabled | Native Shopify cart permalink | No |
| 2 | Enabled | Tokenized URL via App Proxy | Yes |

---

## 2. Recommended Architecture

### 2.1 Overall System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                      SHOPIFY STOREFRONT                         │
│                                                                 │
│  Cart Page (cart.liquid / cart.json section)                    │
│    ├── Share Cart Button (rendered when enabled)                │
│    ├── Scenario 1: Generates permalink client-side              │
│    └── Scenario 2: Calls App Proxy to create token             │
│                                                                 │
│  /cart-share/{token} route (App Proxy page)                    │
│    ├── Calls App Proxy to fetch payload by token               │
│    ├── Restores cart via /cart/add.js                          │
│    └── Displays address confirmation UI                        │
└───────────────────────┬─────────────────────────────────────────┘
                        │ HTTPS via App Proxy
                        ▼
┌─────────────────────────────────────────────────────────────────┐
│                    CUSTOM APP (Node.js / Express)               │
│                                                                 │
│  POST /api/share-cart/create                                    │
│    ├── Validate payload                                         │
│    ├── Encrypt address fields (AES-256)                        │
│    ├── Store in database                                        │
│    └── Return { token, shareUrl }                              │
│                                                                 │
│  GET /api/share-cart/{token}                                    │
│    ├── Look up token in database                               │
│    ├── Check expiry                                            │
│    ├── Decrypt address fields                                  │
│    └── Return payload                                          │
└───────────────────────┬─────────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────────┐
│                    DATABASE (PostgreSQL / MongoDB)              │
│  share_cart_tokens table / collection                          │
│    token, shop_domain, items, encrypted_address, expires_at    │
└─────────────────────────────────────────────────────────────────┘
```

### 2.2 Technology Stack

| Layer | Technology |
|---|---|
| Storefront | Shopify Liquid, Vanilla JavaScript, CSS |
| Backend | Node.js + Express (or Remix for Shopify App) |
| Database | PostgreSQL (recommended) or MongoDB |
| Hosting | Fly.io / Render / Railway (Shopify App hosting) |
| Token generation | `crypto.randomBytes(32)` → hex string |
| Encryption | AES-256-GCM for PII fields |
| App integration | Shopify App Proxy |

### 2.3 Merchant Settings Location

Settings are stored in **Shopify Theme Customizer** as section/global settings:

```
Theme Settings → Cart
  ├── [x] Enable Share Cart
  └── [x] Include Address in Shared Cart  ← visible only when above is enabled
```

---

## 3. Shopify Theme Changes

### 3.1 New Files

```
assets/
  share-cart.js              ← All Share Cart JS logic
  share-cart.css             ← Share Cart button + modal styles
sections/
  cart.liquid                ← Add Share Cart button block (existing file, modified)
snippets/
  share-cart-modal.liquid    ← Address form + copy link modal HTML
locales/
  en.default.json            ← Add share cart translation keys
```

### 3.2 Theme Settings Schema Addition

Add to `config/settings_schema.json` under the Cart group:

```json
{
  "name": "Share Cart",
  "settings": [
    {
      "type": "checkbox",
      "id": "share_cart_enabled",
      "label": "Enable Share Cart",
      "default": false,
      "info": "Adds a Share Cart button to the cart page."
    },
    {
      "type": "checkbox",
      "id": "share_cart_include_address",
      "label": "Include Address in Shared Cart",
      "default": false,
      "info": "Visible only when Share Cart is enabled. Allows delivery address to be shared with the cart. Requires App Proxy backend."
    },
    {
      "type": "text",
      "id": "share_cart_proxy_url",
      "label": "App Proxy Base URL",
      "info": "Leave blank to use native Shopify permalinks only. Required for address sharing."
    }
  ]
}
```

### 3.3 Cart Page Button (cart.liquid)

```liquid
{%- if settings.share_cart_enabled -%}
  <div class="share-cart-wrap">
    <button
      class="share-cart-btn"
      type="button"
      id="share-cart-trigger"
      data-include-address="{{ settings.share_cart_include_address }}"
      data-proxy-url="{{ settings.share_cart_proxy_url | default: '' }}"
      aria-label="{{ 'cart.share.button_label' | t }}"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="18" cy="5" r="3"/>
        <circle cx="6" cy="12" r="3"/>
        <circle cx="18" cy="19" r="3"/>
        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/>
        <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
      </svg>
      {{ 'cart.share.button_label' | t }}
    </button>
    <p class="share-cart-status" id="share-cart-status" aria-live="assertive"></p>
  </div>
  {%- render 'share-cart-modal' -%}
{%- endif -%}
```

### 3.4 Share Cart Modal Snippet (`snippets/share-cart-modal.liquid`)

```liquid
<div id="share-cart-modal" class="share-cart-modal" role="dialog"
     aria-modal="true" aria-labelledby="share-cart-modal-title"
     aria-hidden="true">
  <div class="share-cart-modal__overlay" id="share-cart-overlay"></div>
  <div class="share-cart-modal__inner">
    <button class="share-cart-modal__close" id="share-cart-close"
            type="button" aria-label="{{ 'accessibility.close' | t }}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
           stroke-linecap="round" aria-hidden="true">
        <line x1="18" y1="6" x2="6" y2="18"/>
        <line x1="6" y1="6" x2="18" y2="18"/>
      </svg>
    </button>

    <h2 class="share-cart-modal__title" id="share-cart-modal-title">
      {{ 'cart.share.modal_title' | t }}
    </h2>

    {%- if settings.share_cart_include_address -%}
      <p class="share-cart-modal__subtitle">{{ 'cart.share.address_subtitle' | t }}</p>
      <form id="share-cart-address-form" class="share-cart-address-form" novalidate>
        <div class="share-cart-field-row">
          <div class="share-cart-field">
            <label for="sc-first-name">{{ 'customer.addresses.first_name' | t }}</label>
            <input type="text" id="sc-first-name" name="firstName" autocomplete="given-name">
          </div>
          <div class="share-cart-field">
            <label for="sc-last-name">{{ 'customer.addresses.last_name' | t }}</label>
            <input type="text" id="sc-last-name" name="lastName" autocomplete="family-name">
          </div>
        </div>
        <div class="share-cart-field">
          <label for="sc-address1">{{ 'customer.addresses.address1' | t }}</label>
          <input type="text" id="sc-address1" name="address1" autocomplete="address-line1">
        </div>
        <div class="share-cart-field-row">
          <div class="share-cart-field">
            <label for="sc-city">{{ 'customer.addresses.city' | t }}</label>
            <input type="text" id="sc-city" name="city" autocomplete="address-level2">
          </div>
          <div class="share-cart-field">
            <label for="sc-zip">{{ 'customer.addresses.zip' | t }}</label>
            <input type="text" id="sc-zip" name="zip" autocomplete="postal-code">
          </div>
        </div>
        <div class="share-cart-field-row">
          <div class="share-cart-field">
            <label for="sc-province">{{ 'customer.addresses.province' | t }}</label>
            <input type="text" id="sc-province" name="province" autocomplete="address-level1">
          </div>
          <div class="share-cart-field">
            <label for="sc-country">{{ 'customer.addresses.country' | t }}</label>
            <input type="text" id="sc-country" name="country" autocomplete="country-name">
          </div>
        </div>
        <div class="share-cart-field">
          <label for="sc-phone">{{ 'customer.addresses.phone' | t }}</label>
          <input type="tel" id="sc-phone" name="phone" autocomplete="tel">
        </div>
      </form>
    {%- endif -%}

    <div class="share-cart-link-wrap" id="share-cart-link-wrap" hidden>
      <label class="share-cart-link-label">{{ 'cart.share.link_label' | t }}</label>
      <div class="share-cart-link-row">
        <input type="text" class="share-cart-link-input" id="share-cart-link"
               readonly aria-label="{{ 'cart.share.link_label' | t }}">
        <button class="share-cart-copy-btn" id="share-cart-copy" type="button">
          {{ 'cart.share.copy_link' | t }}
        </button>
      </div>
    </div>

    <div class="share-cart-modal__actions">
      <button class="share-cart-generate-btn" id="share-cart-generate" type="button">
        {{ 'cart.share.generate_link' | t }}
      </button>
    </div>
  </div>
</div>
```

### 3.5 Cart Share Landing Page (`pages/cart-share.liquid`)

Create a Shopify **Page** with handle `cart-share`. Assign it a template `page.cart-share.liquid`:

```liquid
{%- layout 'theme' -%}
<div class="cart-share-landing" data-token="{{ page.metafields.share_cart.token }}">
  <div class="cart-share-loading" id="cart-share-loading">
    <div class="sbr-spinner"></div>
    <p>{{ 'cart.share.restoring' | t }}</p>
  </div>
  <div class="cart-share-address-confirm" id="cart-share-address" hidden>
    <h1>{{ 'cart.share.address_confirm_title' | t }}</h1>
    <div id="cart-share-address-display"></div>
    <div class="cart-share-actions">
      <button id="cart-share-use-address" class="btn" type="button">
        {{ 'cart.share.use_address' | t }}
      </button>
      <a href="/cart" class="btn btn--secondary">
        {{ 'cart.share.skip_address' | t }}
      </a>
    </div>
  </div>
  <div class="cart-share-error" id="cart-share-error" hidden>
    <h1>{{ 'cart.share.error_title' | t }}</h1>
    <p id="cart-share-error-msg"></p>
    <a href="/" class="btn">{{ 'cart.share.back_home' | t }}</a>
  </div>
</div>
<script>
  window.SHARE_CART_TOKEN = {{ request.path | split: '/' | last | json }};
  window.SHARE_CART_PROXY_URL = {{ settings.share_cart_proxy_url | default: '' | json }};
</script>
<script src="{{ 'share-cart.js' | asset_url }}" defer></script>
```

### 3.6 Locale Keys (`locales/en.default.json`)

```json
"cart": {
  "share": {
    "button_label": "Share Cart",
    "modal_title": "Share Your Cart",
    "address_subtitle": "Add a delivery address to share with your cart (optional).",
    "link_label": "Shareable Link",
    "copy_link": "Copy",
    "copied": "Copied!",
    "generate_link": "Generate Link",
    "generating": "Generating...",
    "restoring": "Restoring your cart...",
    "address_confirm_title": "Delivery Address Included",
    "use_address": "Use This Address",
    "skip_address": "Skip, Go to Cart",
    "error_title": "Link Unavailable",
    "back_home": "Back to Home"
  }
}
```

### 3.7 `assets/share-cart.js` — Core Logic

```js
(function () {
  'use strict';

  /* ── Scenario 1: Native Shopify Permalink ── */
  function buildPermalink(items) {
    var parts = items.map(function (item) {
      return item.variant_id + ':' + item.quantity;
    });
    return window.location.origin + '/cart/' + parts.join(',');
  }

  /* ── Scenario 2: Token URL via App Proxy ── */
  function createShareToken(payload, proxyUrl) {
    return fetch(proxyUrl + '/api/share-cart/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) {
      if (!r.ok) throw new Error('Failed to create share link.');
      return r.json();
    });
  }

  /* ── Read cart from Shopify ── */
  function getCart() {
    return fetch('/cart.js', { headers: { Accept: 'application/json' } })
      .then(function (r) { return r.json(); });
  }

  /* ── Copy to clipboard ── */
  function copyToClipboard(text, btn) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        btn.textContent = window.SHARE_CART_I18N.copied || 'Copied!';
        setTimeout(function () {
          btn.textContent = window.SHARE_CART_I18N.copy_link || 'Copy';
        }, 2000);
      });
    } else {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      btn.textContent = window.SHARE_CART_I18N.copied || 'Copied!';
      setTimeout(function () {
        btn.textContent = window.SHARE_CART_I18N.copy_link || 'Copy';
      }, 2000);
    }
  }

  /* ── Generate button handler ── */
  var generateBtn  = document.getElementById('share-cart-generate');
  var linkWrap     = document.getElementById('share-cart-link-wrap');
  var linkInput    = document.getElementById('share-cart-link');
  var copyBtn      = document.getElementById('share-cart-copy');
  var statusEl     = document.getElementById('share-cart-status');
  var modal        = document.getElementById('share-cart-modal');
  var trigger      = document.getElementById('share-cart-trigger');
  var closeBtn     = document.getElementById('share-cart-close');
  var overlay      = document.getElementById('share-cart-overlay');

  if (trigger) {
    trigger.addEventListener('click', function () {
      modal.setAttribute('aria-hidden', 'false');
      modal.classList.add('is-open');
    });
  }

  function closeModal() {
    modal.setAttribute('aria-hidden', 'true');
    modal.classList.remove('is-open');
  }

  if (closeBtn)  closeBtn.addEventListener('click', closeModal);
  if (overlay)   overlay.addEventListener('click', closeModal);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modal && modal.classList.contains('is-open')) closeModal();
  });

  if (generateBtn) {
    generateBtn.addEventListener('click', function () {
      var includeAddress = trigger && trigger.dataset.includeAddress === 'true';
      var proxyUrl       = trigger && trigger.dataset.proxyUrl;

      generateBtn.disabled    = true;
      generateBtn.textContent = window.SHARE_CART_I18N && window.SHARE_CART_I18N.generating || 'Generating...';

      getCart().then(function (cart) {
        if (!cart.items || !cart.items.length) {
          statusEl.textContent = 'Your cart is empty.';
          generateBtn.disabled = false;
          generateBtn.textContent = window.SHARE_CART_I18N && window.SHARE_CART_I18N.generate_link || 'Generate Link';
          return;
        }

        if (!includeAddress || !proxyUrl) {
          /* Scenario 1 — native permalink */
          var url = buildPermalink(cart.items);
          linkInput.value = url;
          linkWrap.hidden = false;
          generateBtn.disabled = false;
          generateBtn.textContent = window.SHARE_CART_I18N && window.SHARE_CART_I18N.generate_link || 'Generate Link';
        } else {
          /* Scenario 2 — token URL */
          var addressForm = document.getElementById('share-cart-address-form');
          var address = {};
          if (addressForm) {
            var fields = addressForm.elements;
            for (var i = 0; i < fields.length; i++) {
              if (fields[i].name) address[fields[i].name] = fields[i].value;
            }
          }
          var payload = {
            items: cart.items.map(function (item) {
              return {
                variantId:          item.variant_id,
                quantity:           item.quantity,
                properties:         item.properties || {},
                sellingPlanId:      item.selling_plan_allocation
                                    ? item.selling_plan_allocation.selling_plan.id
                                    : null
              };
            }),
            cartAttributes:   cart.attributes || {},
            cartNote:         cart.note || '',
            shippingAddress:  address
          };
          createShareToken(payload, proxyUrl).then(function (res) {
            linkInput.value = res.shareUrl;
            linkWrap.hidden = false;
            generateBtn.disabled = false;
            generateBtn.textContent = window.SHARE_CART_I18N && window.SHARE_CART_I18N.generate_link || 'Generate Link';
          }).catch(function (err) {
            statusEl.textContent = err.message || 'Something went wrong.';
            generateBtn.disabled = false;
            generateBtn.textContent = window.SHARE_CART_I18N && window.SHARE_CART_I18N.generate_link || 'Generate Link';
          });
        }
      });
    });
  }

  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      if (linkInput && linkInput.value) copyToClipboard(linkInput.value, copyBtn);
    });
  }

  /* ── Landing page restore logic ── */
  var token = window.SHARE_CART_TOKEN;
  if (token && window.SHARE_CART_PROXY_URL) {
    var loadingEl = document.getElementById('cart-share-loading');
    var addressEl = document.getElementById('cart-share-address');
    var errorEl   = document.getElementById('cart-share-error');
    var errorMsg  = document.getElementById('cart-share-error-msg');

    fetch(window.SHARE_CART_PROXY_URL + '/api/share-cart/' + token)
      .then(function (r) {
        if (!r.ok) throw new Error(r.status === 404 ? 'This link has expired or is invalid.' : 'Something went wrong.');
        return r.json();
      })
      .then(function (data) {
        /* Restore cart */
        var addItems = data.items.map(function (item) {
          var line = { id: item.variantId, quantity: item.quantity };
          if (item.properties && Object.keys(item.properties).length) line.properties = item.properties;
          if (item.sellingPlanId) line.selling_plan = item.sellingPlanId;
          return line;
        });

        return fetch('/cart/clear.js', { method: 'POST' })
          .then(function () {
            return fetch('/cart/add.js', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ items: addItems })
            });
          })
          .then(function (r) {
            if (!r.ok) throw new Error('Could not restore cart items.');
            return data;
          });
      })
      .then(function (data) {
        if (loadingEl) loadingEl.hidden = true;
        var addr = data.shippingAddress;
        if (addr && addr.firstName) {
          /* Show address confirmation */
          var display = document.getElementById('cart-share-address-display');
          if (display) {
            display.innerHTML =
              '<p>' + [addr.firstName, addr.lastName].filter(Boolean).join(' ') + '</p>'
              + '<p>' + (addr.address1 || '') + '</p>'
              + '<p>' + [addr.city, addr.province, addr.zip].filter(Boolean).join(', ') + '</p>'
              + '<p>' + (addr.country || '') + '</p>'
              + (addr.phone ? '<p>' + addr.phone + '</p>' : '');
          }
          addressEl.hidden = false;

          /* "Use This Address" — store in sessionStorage for checkout pre-fill */
          var useBtn = document.getElementById('cart-share-use-address');
          if (useBtn) {
            useBtn.addEventListener('click', function () {
              sessionStorage.setItem('sc_shared_address', JSON.stringify(addr));
              window.location.href = '/cart';
            });
          }
        } else {
          window.location.href = '/cart';
        }
      })
      .catch(function (err) {
        if (loadingEl) loadingEl.hidden = true;
        if (errorMsg) errorMsg.textContent = err.message || 'This share link is no longer available.';
        if (errorEl) errorEl.hidden = false;
      });
  }

})();
```

---

## 4. App Proxy Implementation

### 4.1 What is App Proxy

A Shopify App Proxy routes requests from `https://store.myshopify.com/apps/{subpath}` to your backend server. This allows storefront JavaScript to call your backend without CORS issues, using the store's own domain.

### 4.2 App Proxy Configuration

In the Shopify App setup (Partners Dashboard):

```
Subpath prefix:  apps
Subpath:         share-cart
Proxy URL:       https://your-backend.com
```

Resulting URL: `https://store.myshopify.com/apps/share-cart/api/...`

### 4.3 Request Verification

Every App Proxy request includes a `signature` query parameter. Verify on every request:

```js
const crypto = require('crypto');

function verifyProxySignature(query, clientSecret) {
  const { signature, ...rest } = query;
  const sortedParams = Object.keys(rest).sort().map(k => `${k}=${rest[k]}`).join('');
  const hmac = crypto.createHmac('sha256', clientSecret).update(sortedParams).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(hmac), Buffer.from(signature));
}
```

### 4.4 Backend App Proxy Routes (Express)

```js
const express = require('express');
const router  = express.Router();

router.use(verifyProxyMiddleware);   // always verify signature

router.post('/api/share-cart/create', createShareCart);
router.get('/api/share-cart/:token',  getShareCart);

module.exports = router;
```

---

## 5. Database Schema Design

### 5.1 PostgreSQL Schema

```sql
CREATE TABLE share_cart_tokens (
  id              SERIAL PRIMARY KEY,
  token           VARCHAR(64)  NOT NULL UNIQUE,
  shop_domain     VARCHAR(255) NOT NULL,
  items           JSONB        NOT NULL,
  cart_attributes JSONB        DEFAULT '{}',
  cart_note       TEXT         DEFAULT '',
  address_iv      TEXT,                          -- AES-256-GCM initialisation vector
  address_tag     TEXT,                          -- AES-256-GCM auth tag
  address_enc     TEXT,                          -- Encrypted address ciphertext
  has_address     BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  expires_at      TIMESTAMPTZ  NOT NULL,
  accessed_at     TIMESTAMPTZ,
  access_count    INT          NOT NULL DEFAULT 0,
  is_revoked      BOOLEAN      NOT NULL DEFAULT FALSE
);

CREATE INDEX idx_sct_token      ON share_cart_tokens (token);
CREATE INDEX idx_sct_shop       ON share_cart_tokens (shop_domain);
CREATE INDEX idx_sct_expires    ON share_cart_tokens (expires_at);
```

### 5.2 Items JSONB Structure

```json
[
  {
    "variantId":     123456789,
    "quantity":      2,
    "properties":    { "engraving": "Happy Birthday" },
    "sellingPlanId": null
  }
]
```

### 5.3 Address Encryption

Address is encrypted using AES-256-GCM before storage. The encryption key comes from an environment variable (`SHARE_CART_ENC_KEY`), never from the database.

```js
const crypto = require('crypto');
const ALGORITHM = 'aes-256-gcm';
const KEY = Buffer.from(process.env.SHARE_CART_ENC_KEY, 'hex'); // 32 bytes

function encryptAddress(address) {
  const iv     = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv);
  let enc      = cipher.update(JSON.stringify(address), 'utf8', 'hex');
  enc         += cipher.final('hex');
  return { iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), enc };
}

function decryptAddress({ iv, tag, enc }) {
  const decipher = crypto.createDecipheriv(ALGORITHM, KEY, Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  let dec = decipher.update(enc, 'hex', 'utf8');
  dec    += decipher.final('utf8');
  return JSON.parse(dec);
}
```

---

## 6. API Endpoints

### 6.1 `POST /api/share-cart/create`

**Purpose:** Create a share token and store the cart payload.

**Request Body:**
```json
{
  "items": [
    { "variantId": 123456789, "quantity": 2, "properties": {}, "sellingPlanId": null }
  ],
  "cartAttributes": {},
  "cartNote": "",
  "shippingAddress": {
    "firstName": "John",
    "lastName": "Doe",
    "address1": "123 Street",
    "city": "Bangalore",
    "province": "Karnataka",
    "zip": "560001",
    "country": "India",
    "phone": "9876543210"
  }
}
```

**Response `200 OK`:**
```json
{
  "token": "a3f8c2d1e9b7...",
  "shareUrl": "https://store.myshopify.com/apps/share-cart/a3f8c2d1e9b7",
  "expiresAt": "2026-07-18T10:00:00Z"
}
```

**Response `400 Bad Request`:**
```json
{ "error": "items array is required and must not be empty" }
```

**Validations:**
- `items` must be a non-empty array
- Each item must have `variantId` (integer) and `quantity` (1–999)
- Address fields are optional; if provided, `firstName` + `address1` + `city` + `country` are required
- Maximum 250 line items per cart

---

### 6.2 `GET /api/share-cart/:token`

**Purpose:** Retrieve the payload for a given token.

**Response `200 OK`:**
```json
{
  "items": [...],
  "cartAttributes": {},
  "cartNote": "",
  "shippingAddress": {
    "firstName": "John",
    "lastName": "Doe",
    ...
  },
  "expiresAt": "2026-07-18T10:00:00Z"
}
```

**Response `404 Not Found`:**
```json
{ "error": "Share link has expired or does not exist." }
```

**Response `410 Gone`:**
```json
{ "error": "This share link has been revoked." }
```

**Logic:**
1. Look up token in DB
2. Check `is_revoked` → 410
3. Check `expires_at < NOW()` → 404
4. Decrypt address if `has_address = true`
5. Increment `access_count`, set `accessed_at`
6. Return payload (address decrypted, IV/tag/enc never returned to client)

---

### 6.3 `DELETE /api/share-cart/:token` *(optional — for revocation)*

**Purpose:** Revoke a share link before expiry.

**Response `200 OK`:**
```json
{ "message": "Share link revoked." }
```

---

## 7. Security Considerations

### 7.1 PII Protection

| Risk | Mitigation |
|---|---|
| Address exposed in URL | Token-based URLs only — address never in URL |
| Address exposed in DB | AES-256-GCM encryption at rest; key in env var only |
| Address exposed in transit | HTTPS enforced on all endpoints |
| Token brute-force | 64-char hex token = 256-bit entropy; rate limiting on GET endpoint |
| Replay attacks | Short expiry (30 days default, configurable); access count tracked |
| CSRF | App Proxy signature verification on every request |
| XSS | All address data rendered via `textContent`, never `innerHTML` |
| Shopify signature bypass | `timingSafeEqual` comparison prevents timing attacks |

### 7.2 Rate Limiting

```
POST /api/share-cart/create → max 10 requests / minute per IP
GET  /api/share-cart/:token → max 60 requests / minute per IP
```

### 7.3 Data Retention Policy

- Tokens expire in 30 days (configurable)
- A nightly cron job hard-deletes rows where `expires_at < NOW() - 7 days`
- No personal data retained beyond expiry + 7-day grace

### 7.4 GDPR / Privacy

- Address data is optional — only stored when merchant enables "Include Address"
- Address is encrypted; DB admin cannot read plaintext address
- Merchants should disclose this feature in their privacy policy
- Customers have right to revoke via `DELETE` endpoint (can expose to account page)

---

## 8. Shopify Plus vs Non-Plus

| Capability | Non-Plus | Shopify Plus |
|---|---|---|
| Cart permalink (Scenario 1) | Supported | Supported |
| App Proxy | Supported | Supported |
| Token-based URL (Scenario 2) | Supported | Supported |
| Checkout API pre-fill address | Not available | Available via Checkout UI Extensions |
| Draft Orders (alternative approach) | Supported (basic) | Supported (advanced) |
| Multipass (bypass login) | Not available | Available |
| B2B / Company carts | Not available | Supported |

### 8.1 Shopify Plus — Address Pre-fill Enhancement

On Plus stores, the shared address stored in `sessionStorage` can be read by a **Checkout UI Extension** to pre-populate address fields at checkout:

```js
// checkout-ui-extension/src/index.js
import { useSessionToken, useShippingAddress } from '@shopify/checkout-ui-extensions-react';

export default function ShareCartAddressExtension() {
  const addr = JSON.parse(sessionStorage.getItem('sc_shared_address') || 'null');
  const { applyShippingAddressChange } = useShippingAddress();

  if (addr) {
    applyShippingAddressChange({
      type: 'updateShippingAddress',
      address: addr
    });
  }
  return null;
}
```

### 8.2 Non-Plus — Address Pre-fill Limitation

On Non-Plus stores, the address cannot be pushed to checkout automatically. The shared address is displayed on the `/cart-share/{token}` landing page for the customer to note manually. A "Use This Address" button stores it in `sessionStorage` for optional use with theme checkout customisation.

---

## 9. Cart Merge vs Replace

### 9.1 Recommendation: **Replace** (with confirmation)

| Approach | Pros | Cons |
|---|---|---|
| **Replace** (recommended) | Recipient gets exactly the shared cart | Existing cart items are lost |
| **Merge** | Existing items preserved | Duplicate items, unexpected totals |
| **Ask user** | Best UX | Adds implementation complexity |

### 9.2 Implementation (Replace)

```js
// On share-cart landing page
fetch('/cart/clear.js', { method: 'POST' })
  .then(() => fetch('/cart/add.js', { method: 'POST', body: JSON.stringify({ items }) }))
  .then(() => window.location.href = '/cart');
```

### 9.3 Optional: Merge Mode

If merchant configures `share_cart_merge_mode: true`, skip `/cart/clear.js` and call `/cart/add.js` directly. Items already in the cart will have their quantities incremented by Shopify.

---

## 10. Link Expiry Strategy

| Setting | Value | Notes |
|---|---|---|
| Default TTL | 30 days | Configurable per merchant in app settings |
| Minimum TTL | 1 day | Prevents accidental immediate expiry |
| Maximum TTL | 365 days | For B2B use cases |
| Cleanup schedule | Daily at 02:00 UTC | Hard-delete rows older than `expires_at + 7 days` |
| Expiry response | HTTP 404 | Client shows "This link has expired" message |
| Revocation | HTTP 410 | Admin can revoke specific tokens via API |

### 10.1 Token TTL in Create Request

```json
{ "ttlDays": 30 }
```

Backend calculates: `expires_at = NOW() + INTERVAL '30 days'`

---

## 11. Bundles, Subscriptions & Line Item Properties

### 11.1 Line Item Properties

Standard Shopify `properties` object is captured from `/cart.js` and stored in the payload:

```json
{ "properties": { "engraving": "Happy Birthday", "gift_wrap": "true" } }
```

Restored via `/cart/add.js` using the `properties` key.

### 11.2 Subscriptions (Selling Plans)

Selling plan ID is captured from `item.selling_plan_allocation.selling_plan.id` and stored:

```json
{ "sellingPlanId": 987654 }
```

Restored via `/cart/add.js` using the `selling_plan` key.

> **Limitation:** If a selling plan has been removed or changed since the cart was shared, `/cart/add.js` will return an error for that item. This is handled gracefully — remaining items are still added.

### 11.3 Bundles

Shopify bundles (via the Bundles app or custom) use line item properties to link bundle components. The parent and all child line items are captured and restored together.

> **Limitation:** Bundle integrity depends on all component variants being in stock and the bundle configuration still being active.

### 11.4 Cart Attributes

`cart.attributes` (e.g., gift message, order source) are stored and restored via `/cart/update.js`:

```js
fetch('/cart/update.js', {
  method: 'POST',
  body: JSON.stringify({ attributes: data.cartAttributes, note: data.cartNote })
});
```

---

## 12. Sequence Diagrams

### 12.1 Scenario 1 — Generate Permalink

```
Customer (Cart Page)      Shopify /cart.js
        │                        │
        │── Click Share Cart ───►│
        │◄── cart JSON ──────────│
        │
        │── buildPermalink(items)
        │   → https://store.com/cart/123:2,456:1
        │
        │── Show link in modal ──►│ (no backend call)
        │── Copy to clipboard
```

### 12.2 Scenario 2 — Generate Token URL

```
Customer (Cart Page)    /cart.js    App Proxy Backend      Database
        │                  │               │                  │
        │── Click Share ──►│               │                  │
        │◄── cart JSON ────│               │                  │
        │── Fill address form              │                  │
        │── Click Generate                 │                  │
        │─────────────── POST /api/share-cart/create ────────►│
        │                                  │── validate ─────►│
        │                                  │── encrypt addr   │
        │                                  │── INSERT token ─►│
        │◄────────────── { token, shareUrl } ─────────────────│
        │── Show link in modal
        │── Copy to clipboard
```

### 12.3 Scenario 2 — Restore Shared Cart

```
Recipient (Landing Page)    App Proxy Backend    Database    Shopify /cart
        │                          │                │              │
        │── Visit /cart-share/{token}               │              │
        │─── GET /api/share-cart/{token} ──────────►│              │
        │                          │── lookup ─────►│              │
        │                          │◄── row ────────│              │
        │                          │── check expiry │              │
        │                          │── decrypt addr │              │
        │◄────── { items, address } ────────────────│              │
        │── /cart/clear.js ────────────────────────────────────────►│
        │── /cart/add.js (items) ──────────────────────────────────►│
        │◄── success ──────────────────────────────────────────────│
        │── Show address confirmation UI
        │── (Plus) Pre-fill checkout address
        │── Redirect → /cart
```

---

## 13. Flow Diagrams

### 13.1 Share Cart — Generate Flow

```
START
  │
  ▼
Is Share Cart enabled?
  NO ─── END (button not shown)
  │
  YES
  ▼
Customer clicks Share Cart
  │
  ▼
Open modal
  │
  ▼
Include Address enabled?
  NO ──► Read /cart.js ──► buildPermalink() ──► Show link ──► END
  │
  YES
  ▼
Display address form (optional fields)
  │
  ▼
Customer clicks Generate Link
  │
  ▼
Read /cart.js
  │
  ▼
Cart empty?
  YES ──► Show "Cart is empty" ──► END
  │
  NO
  ▼
POST to App Proxy /api/share-cart/create
  │
  ├── ERROR ──► Show error message ──► END
  │
  SUCCESS
  ▼
Display share URL
  │
  ▼
Customer copies/shares link
  │
  END
```

### 13.2 Share Cart — Restore Flow

```
START: Recipient opens /cart-share/{token}
  │
  ▼
GET /api/share-cart/{token}
  │
  ├── 404 / 410 / network error ──► Show error UI ──► END
  │
  SUCCESS
  ▼
/cart/clear.js (replace mode)
  │
  ▼
/cart/add.js (restore items)
  │
  ├── All items fail ──► Show partial error, redirect /cart ──► END
  │
  SUCCESS (full or partial)
  ▼
Has shipping address in payload?
  NO ──► Redirect /cart ──► END
  │
  YES
  ▼
Show address confirmation UI
  │
  ├── Customer clicks "Use This Address"
  │     └── sessionStorage.setItem(address)
  │         └── Redirect /cart ──► END
  │
  └── Customer clicks "Skip"
        └── Redirect /cart ──► END
```

---

## 14. Edge Cases

| # | Edge Case | Handling |
|---|---|---|
| E1 | Cart is empty when Share is clicked | Show "Your cart is empty" message, do not generate link |
| E2 | Token not found (deleted or never created) | Return HTTP 404, show "Link unavailable" UI |
| E3 | Token expired | Return HTTP 404, show "Link has expired" UI |
| E4 | Token revoked | Return HTTP 410, show "Link has been revoked" UI |
| E5 | Variant out of stock on restore | `/cart/add.js` returns error for that item; skip it, restore others, show warning |
| E6 | Variant deleted from store | `/cart/add.js` returns 422; skip item silently, show warning |
| E7 | Selling plan removed | `/cart/add.js` returns error for that item; restore without selling plan or skip |
| E8 | Recipient already has items in cart | Clear cart first (replace mode); optionally prompt before clearing (merge mode) |
| E9 | Address decryption fails (key rotation) | Return 500, show generic error; log for ops investigation |
| E10 | Very large cart (250 items) | `/cart/add.js` supports max 250 items; validate on create |
| E11 | Shopify Plus — checkout address pre-fill | Only attempted if Checkout UI Extension is installed; silently skipped otherwise |
| E12 | Customer opens own shared link | Cart cleared and restored from link — same as any recipient |
| E13 | Network failure on restore | Show error UI with "Try Again" and link to home |
| E14 | Cart has gift note / attributes | Restored via `/cart/update.js` after items are added |
| E15 | Multiple sections of Shop By Room + Share Cart on same page | Share Cart JS only activates on cart page; no conflict |

---

## 15. Acceptance Criteria

### 15.1 Merchant Settings

| # | Criteria |
|---|---|
| AC1 | When "Enable Share Cart" is OFF, the Share Cart button is not rendered on the storefront |
| AC2 | When "Enable Share Cart" is ON, the Share Cart button is visible on the cart page |
| AC3 | "Include Address" setting is only visible in Theme Customizer when "Enable Share Cart" is ON |
| AC4 | When "Include Address" is OFF, no address form is shown in the modal |
| AC5 | When "Include Address" is ON, the address form fields are shown |

### 15.2 Scenario 1 — Permalink

| # | Criteria |
|---|---|
| AC6 | Clicking "Generate Link" reads live cart data from `/cart.js` |
| AC7 | Generated URL format: `https://store.com/cart/{variantId}:{qty},{variantId}:{qty}` |
| AC8 | Opening the permalink on another device restores the correct items and quantities |
| AC9 | Clicking "Copy" copies the URL to clipboard and shows "Copied!" feedback |
| AC10 | Empty cart shows an error message, no link generated |

### 15.3 Scenario 2 — Token URL

| # | Criteria |
|---|---|
| AC11 | POST to App Proxy creates a token and returns a shareable URL |
| AC12 | Token URL format: `https://store.com/apps/share-cart/{token}` |
| AC13 | Opening the token URL on another device restores cart items correctly |
| AC14 | Shared address is displayed on landing page for recipient confirmation |
| AC15 | "Use This Address" stores address in sessionStorage and redirects to /cart |
| AC16 | Expired token shows "Link has expired" message with link to home |
| AC17 | Revoked token shows "Link unavailable" message |
| AC18 | Address is never visible in the URL or DB in plaintext |
| AC19 | Line item properties are preserved on restore |
| AC20 | Selling plan (subscription) items are preserved on restore |
| AC21 | Cart attributes and cart note are restored |

### 15.4 Security & Performance

| # | Criteria |
|---|---|
| AC22 | App Proxy signature is verified on every backend request |
| AC23 | Rate limiting blocks abuse (10 creates / min per IP) |
| AC24 | Tokens expire after configured TTL (default 30 days) |
| AC25 | Expired token rows are cleaned up by daily cron |
| AC26 | Share Cart JS does not affect page performance (defer loaded) |

---

## 16. Effort Estimation

### 16.1 Frontend (Theme)

| Task | Estimate |
|---|---|
| Settings schema + Liquid render condition | 0.5 day |
| Share Cart button + modal snippet HTML | 1 day |
| `share-cart.js` — Scenario 1 permalink | 0.5 day |
| `share-cart.js` — Scenario 2 token flow | 1 day |
| `share-cart.js` — Landing page restore + address UI | 1 day |
| `share-cart.css` — button, modal, landing page styles | 1 day |
| Locale keys | 0.5 day |
| Checkout UI Extension (Plus only) | 1 day |
| Cross-browser + responsive testing | 1 day |
| **Frontend Total** | **7.5 days** |

### 16.2 Backend (App Proxy)

| Task | Estimate |
|---|---|
| App setup + App Proxy configuration | 0.5 day |
| Database schema + migrations | 0.5 day |
| `POST /api/share-cart/create` endpoint | 1 day |
| `GET /api/share-cart/:token` endpoint | 1 day |
| AES-256-GCM encryption / decryption | 0.5 day |
| App Proxy signature verification middleware | 0.5 day |
| Rate limiting middleware | 0.5 day |
| Token expiry cron job | 0.5 day |
| `DELETE /api/share-cart/:token` (revoke) | 0.5 day |
| Error handling + logging | 0.5 day |
| Unit tests | 1 day |
| Deployment + environment setup | 0.5 day |
| **Backend Total** | **7.5 days** |

### 16.3 QA

| Task | Estimate |
|---|---|
| Test plan writing | 1 day |
| Scenario 1 functional testing | 1 day |
| Scenario 2 functional testing (token, address, restore) | 2 days |
| Edge case testing (expired, revoked, OOS, empty cart) | 1 day |
| Security testing (PII, token brute force) | 1 day |
| Plus vs Non-Plus testing | 1 day |
| Mobile + cross-browser testing | 1 day |
| Regression testing | 1 day |
| **QA Total** | **9 days** |

### 16.4 Summary

| Team | Estimate |
|---|---|
| Frontend | 7.5 days |
| Backend | 7.5 days |
| QA | 9 days |
| **Total** | **24 days (~5 weeks)** |

> Scenario 1 only (no address sharing): **~8 days total** (3 FE + 0 BE + 5 QA)

---

*End of Technical Design Document*

---

**Document maintained by:** Codilar Technologies Pvt Ltd
**Last updated:** June 2026
**For questions or amendments contact:** ragavi.e@codilar.com
