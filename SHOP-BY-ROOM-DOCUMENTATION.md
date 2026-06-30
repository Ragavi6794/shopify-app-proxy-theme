# Shop By Room — Technical Documentation

**Project:** Annabelle Theme — Shop By Room Feature
**Version:** 2.0.0
**Platform:** Shopify OS 2.0
**Prepared by:** Codilar Technologies Pvt Ltd
**Date:** June 2026

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Feature Scope](#2-feature-scope)
3. [Solution Architecture](#3-solution-architecture)
4. [Shopify Section Settings](#4-shopify-section-settings)
5. [Popup Card Documentation](#5-popup-card-documentation)
6. [Shop Entire Room Documentation](#6-shop-entire-room-documentation)
7. [Variant-Specific Hotspot Configuration](#7-variant-specific-hotspot-configuration)
8. [Accessibility Documentation](#8-accessibility-documentation)
9. [Responsive Behavior](#9-responsive-behavior)
10. [Performance Optimizations](#10-performance-optimizations)
11. [File Structure](#11-file-structure)
12. [QA Test Cases](#12-qa-test-cases)
13. [Known Limitations](#13-known-limitations)
14. [Future Enhancements](#14-future-enhancements)

---

## 1. Project Overview

### 1.1 Feature Summary

Shop By Room is a custom Shopify OS 2.0 section that transforms a lifestyle or room image into an interactive, shoppable experience. Merchants upload a curated room photograph and place interactive hotspot markers directly on the products visible in the image. Customers click any hotspot to view a compact product popup card and add items to their cart — without leaving the page.

### 1.2 Business Objective

| Objective | Description |
|---|---|
| Increase conversion | Remove friction between inspiration and purchase |
| Boost AOV | Encourage customers to shop full room looks |
| Enhance discovery | Surface products customers may not find via standard navigation |
| Strengthen brand story | Connect lifestyle imagery with shoppable product moments |

### 1.3 Key Functionality

- Interactive animated hotspot markers placed over a room/lifestyle image
- Compact popup card showing product image, title, price, compare-at price, variant label, and Add to Cart button
- AJAX Add to Cart without page reload
- "Shop Entire Room" — add all available hotspot products in one click
- Variant-level or product-level targeting per hotspot (configurable by merchant)
- Separate hotspot positions for desktop and mobile
- Fully responsive — popup stays within the section on all screen sizes
- Mobile: popup centres in viewport with backdrop; desktop: popup appears adjacent to clicked hotspot

### 1.4 Implementation Note — Metaobject / Metafield

> **Metaobject and Metafield features are NOT part of this implementation.**
>
> They were documented in an earlier version as a potential alternative configuration approach. The current implementation uses **Shopify Section Blocks exclusively** — all hotspot configuration is done through the Theme Customizer block settings. No `room_layout` metaobject, no `room_hotspot` metaobject, and no size/taxonomy metafields are required or used.
>
> If a future requirement calls for reusable room layouts across multiple pages, metaobjects could be reintroduced. For now, section blocks are sufficient and simpler to maintain.

---

## 2. Feature Scope

### 2.1 Admin Features

| Feature | Description |
|---|---|
| **Room image upload (desktop)** | Upload a high-resolution lifestyle/room image |
| **Room image upload (mobile)** | Optional separate image for portrait screens (≤750px). Falls back to desktop image if not provided |
| **Section width** | Toggle between container-width and full-bleed layout |
| **Section heading** | Optional heading displayed above the room image |
| **Hotspot icon style** | Choose from Dot, Plus, Tag, or Bag icon styles for all hotspots |
| **Hotspot creation** | Add up to 20 hotspot blocks via the Theme Customizer |
| **Product mapping** | Each hotspot links to a single Shopify product via the product picker |
| **Variant-specific mode** | Enable per hotspot to target a specific variant by ID instead of the first available variant |
| **Variant ID field** | Manual text field for the specific Shopify variant ID (shown only when variant-specific is enabled) |
| **Hotspot positioning (desktop)** | X/Y position sliders (0–100%) for exact placement on desktop |
| **Hotspot positioning (mobile)** | Separate X/Y overrides for mobile screens (≤750px) |
| **Tooltip label** | Optional short text shown as a tooltip on hover |
| **Hotspot colour** | Colour picker for the hotspot dot background (default: white `#ffffff`) |
| **Enable / disable hotspot** | Toggle individual hotspots on or off without removing configuration |
| **Shop Entire Room button** | Toggle and relabel the CTA button |
| **Custom CSS** | Freeform CSS scoped to the section |

### 2.2 Customer Features

| Feature | Description |
|---|---|
| **Interactive hotspots** | Animated pulsing dots with configurable icon overlaid on the room image |
| **Tooltip display** | Hovering a hotspot shows the configured label |
| **Compact popup card** | Shows product image, title, price, compare-at price, variant label (Option: Value format), and Add to Cart button |
| **Smart popup positioning** | Popup appears to the right of the hotspot; flips left if no space; centres as fallback |
| **AJAX Add to Cart** | Adds selected variant to cart without page reload; cart badge updates automatically |
| **Sold out state** | Add to Cart button disabled with "Sold out" label for unavailable variants |
| **Shop Entire Room** | Single click adds all available hotspot products to cart |
| **Accessibility** | Full keyboard navigation, ARIA labels, screen reader announcements |
| **Mobile responsiveness** | Popup centres in viewport with dimmed backdrop on mobile |

---

## 3. Solution Architecture

### 3.1 File Architecture

```
sections/
  shop-by-room.liquid          ← Section entry point, Liquid data layer, schema
assets/
  shop-by-room.js              ← All JavaScript (IIFE, vanilla JS, ~730 lines)
  shop-by-room.css             ← All styles (scoped CSS, ~1400 lines)
tests/
  shop-by-room.test.js         ← Jest unit tests (53 tests, all pure functions)
```

> No modal snippet file. No `snippets/hotspot-modal.liquid`. The popup card HTML is built entirely in JavaScript by `SBRCard._build()`.

### 3.2 Liquid Architecture

```
shop-by-room.liquid
├── CSS injection (stylesheet_tag + optional custom_css)
├── Section HTML wrapper (.sbr-section, data-sbr-section)
│   ├── Optional header (title + Shop Entire Room button)
│   └── Room image wrapper (.sbr-room-wrapper)
│       ├── <picture> tag (desktop + optional mobile srcset)
│       └── For each block of type "hotspot":
│           ├── Skip if: disabled, no product
│           ├── Pre-capture: variants array JSON, images array JSON
│           ├── Capture: b_product_json (full product object)
│           └── Render <button data-sbr-hotspot data-product-json="...">
│               ├── data-variant-specific="{{ block.settings.is_variant_specific }}"
│               └── data-variant-id="{{ block.settings.variant_id }}"
└── Once per page (sbr_modal_rendered guard):
    ├── inject window.SBR_MONEY_FORMAT
    ├── inject window.SBR_I18N (add_to_cart, sold_out, close — from locale t filter)
    └── load shop-by-room.js (defer)
```

**Key Liquid pattern — inline JSON embedding:**
All product data (variants, images, options) is captured into Liquid variables and assembled into a single JSON object embedded in `data-product-json`. This enables zero-AJAX popup opens — JavaScript reads the attribute directly with `JSON.parse()`.

### 3.3 JavaScript Architecture

`shop-by-room.js` is wrapped in an IIFE (Immediately Invoked Function Expression) to prevent global scope pollution. All code is vanilla ES5-compatible JavaScript.

```
IIFE
├── 1. Helpers
│   ├── money(cents)           — formats price using window.SBR_MONEY_FORMAT
│   ├── salePct(price, cp)     — calculates sale percentage
│   ├── imgSized(url, w)       — appends Shopify CDN width param
│   ├── imgSrc(v, product)     — picks variant or product featured image
│   ├── swatchColor(name)      — maps colour name to hex
│   ├── isColorOption(name)    — detects if an option is a colour swatch
│   ├── resolveVariant()       — finds correct variant (variant-specific or first available)
│   ├── getOptionNames()       — extracts option name array from product
│   ├── getOptionValues()      — extracts option values from variant
│   ├── variantLabel()         — formats "Option: Value | Option: Value" string
│   ├── computeCardPosition()  — pure function for popup positioning math
│   ├── fetchProduct()         — AJAX fallback fetch /products/{handle}.js
│   └── syncCartBadge()        — updates cart count badges in theme header
│
├── 2. Product cache (_cache map — prevents duplicate AJAX fetches)
│
├── 3. Wishlist helpers (wlGet, wlSet, wlSync)
│
├── 4. SBRCard class — compact popup card
│   ├── constructor()          — _build() + wire close/escape/outside-click listeners
│   ├── _build()               — create backdrop (body) and card DOM elements
│   ├── open(btn)              — parse product JSON → _populate() → _show()
│   │                            moves card into section (desktop) or body (mobile)
│   ├── _populate(product, isVariantSpecific, variantId)
│   │                          — resolves variant, builds card HTML, sets image/price/label
│   ├── _show(btn)             — adds .is-open class, calls _position() in rAF
│   ├── _position(btn)         — positions card adjacent to hotspot (desktop: absolute in
│   │                            section; mobile: fixed centred in viewport)
│   ├── _addToCart(atcBtn)     — POST /cart/add.js → syncCartBadge()
│   └── close()                — removes .is-open, clears inline styles, restores focus
│
├── 5. initSection(sectionEl)  — binds hotspot click handlers + Shop All logic
├── 6. applyHotspotPositions() — applies desktop/mobile CSS left/top from data attributes
└── 7. boot()                  — DOMContentLoaded: init all sections, resize listener
```

### 3.4 CSS Architecture

`shop-by-room.css` uses numbered comment blocks:

| Block | Contents |
|---|---|
| 1 | CSS custom properties (colours, radii, easing curves) |
| 2 | Utility (visually-hidden) |
| 3 | Section shell (position: relative, z-index: 1 for stacking context) |
| 4 | Room wrapper (image sizing, hotspot positioning container) |
| 5 | Hotspot dot (size, pulse animation, icon, tooltip) |
| 6 | Shop Entire Room button |
| 7–22 | Quick View modal styles (overlay, modal, gallery, info, options, qty, ATC, accordion) |
| 23 | SBRCard popup card (image, body, price, variant label, ATC button) |
| 24 | Backdrop (mobile fullscreen dim + blur) |
| 25 | Section header mobile responsive (≤600px) |
| 26 | Card mobile responsive (≤600px) |
| 27 | Hotspot mobile size (≤600px: 26px; ≤480px: 22px) |

### 3.5 Data Flow

```
Admin configures hotspot block → saves product + variant settings
                │
                ▼
Liquid embeds full product JSON in data-product-json attribute
  + data-variant-specific="true|false"
  + data-variant-id="123456789"
                │
                ▼
Customer clicks hotspot
                │
                ▼
JS reads data-product-json → JSON.parse()
  ├── SUCCESS → product object available (zero network requests)
  └── FAIL    → fetch /products/{handle}.js → AJAX fallback
                │
                ▼
resolveVariant(variants, isVariantSpecific, variantId)
  ├── isVariantSpecific=true  → find variant by variantId
  └── isVariantSpecific=false → use first available variant
                │
                ▼
SBRCard._populate() → builds card HTML (image, title, price, label, ATC)
                │
                ▼
Card positioned adjacent to hotspot (desktop) or centred in viewport (mobile)
                │
                ▼
Customer clicks "Add to Cart"
  └── POST /cart/add.js → syncCartBadge()
```

### 3.6 Popup Card Positioning Logic

```
Desktop (>600px):
  Card appended to .sbr-section (position: absolute)
  Section has position: relative → card coords are section-relative

  Horizontal:
    1. Right of hotspot → if fits within section width
    2. Left of hotspot  → if right overflows
    3. Centre of section → fallback

  Vertical:
    Align card centre with hotspot centre
    Clamp to section bounds (12px padding)

Mobile (≤600px):
  Card appended to document.body (position: fixed, z-index: 99999)
  Centred in viewport: left = (vw - cardW) / 2, top = (vh - cardH) / 2
  Backdrop shown on document.body (z-index: 99998)
  Max-height: 80% of viewport height
```

### 3.7 i18n — Dynamic Text Strings

All user-facing text in the popup card is read from Shopify locale translation files:

| String | Locale Key | Fallback |
|---|---|---|
| "Add to cart" | `products.product.add_to_cart` | "Add To Cart" |
| "Sold out" | `products.product.sold_out` | "Sold Out" |
| "Close" | `accessibility.close` | "Close" |

These are injected by Liquid into `window.SBR_I18N` at section render time:
```liquid
window.SBR_I18N = {
  addToCart: {{ 'products.product.add_to_cart' | t | json }},
  soldOut:   {{ 'products.product.sold_out'    | t | json }},
  close:     {{ 'accessibility.close'          | t | json }}
};
```

---

## 4. Shopify Section Settings

### 4.1 Section-Level Settings

| Setting | ID | Type | Default | Description |
|---|---|---|---|---|
| Section Width | `section_width` | Select | `container` | `container` = max-width; `full` = 100% viewport width |
| Section Heading | `title` | Text | `Shop The Room` | Heading above the room image. Leave blank to hide |
| Room Image (Desktop) | `room_image` | Image picker | — | Main room image |
| Room Image (Mobile) | `room_image_mobile` | Image picker | — | Optional mobile image (≤750px). Falls back to desktop |
| Hotspot Icon Style | `hotspot_icon_style` | Select | `plus` | `dot`, `plus`, `tag`, or `bag` |
| Show 'Shop Entire Room' | `show_shop_all` | Checkbox | `true` | Toggle the Shop Entire Room CTA |
| Button Label | `shop_all_label` | Text | `Shop Entire Room` | Label for the CTA button |
| Custom CSS | `custom_css` | Textarea | — | CSS scoped to this section only |

### 4.2 Hotspot Block Settings

| Setting | ID | Type | Default | Description |
|---|---|---|---|---|
| Enable Hotspot | `enabled` | Checkbox | `true` | Show or hide without deleting |
| Product | `product` | Product picker | — | Product linked to this hotspot |
| Is Variant Specific? | `is_variant_specific` | Checkbox | `false` | When enabled, uses a specific variant ID instead of the first available |
| Variant ID | `variant_id` | Text | — | Shopify variant ID. Active only when Is Variant Specific is enabled. Get from: Admin → Products → click product → click variant → copy number at end of URL |
| X Position (Desktop) | `x_position` | Range 0–100 | `50` | Horizontal % from left |
| Y Position (Desktop) | `y_position` | Range 0–100 | `50` | Vertical % from top |
| Use Separate Mobile Position | `use_mobile_position` | Checkbox | `false` | Enables mobile X/Y overrides |
| Mobile X Position | `x_position_mobile` | Range 0–100 | `50` | Mobile horizontal override (≤750px) |
| Mobile Y Position | `y_position_mobile` | Range 0–100 | `50` | Mobile vertical override (≤750px) |
| Tooltip Label | `label` | Text | — | Short text on hover tooltip |
| Hotspot Colour | `hotspot_color` | Color | `#ffffff` | Dot background colour |

**Block constraints:** max 20 blocks, type `hotspot`.

---

## 5. Popup Card Documentation

### 5.1 Card Structure

The popup card HTML is built entirely in JavaScript by `SBRCard._build()`. No Liquid snippet is needed.

```
.sbr-card  (role="dialog", tabindex="-1")
  ├── .sbr-card__close        ← X close button
  ├── .sbr-card__img-wrap
  │     └── .sbr-card__img   ← Product image (variant or featured)
  └── .sbr-card__body
        ├── .sbr-card__title  ← Product title (links to PDP)
        ├── .sbr-card__price-row
        │     ├── .sbr-card__price    ← Formatted price
        │     └── .sbr-card__compare  ← Compare-at price (strikethrough, if sale)
        ├── .sbr-card__options
        │     └── .sbr-card__var-label ← "Option: Value | Option: Value"
        └── .sbr-card__atc     ← Add to Cart / Sold Out button
```

### 5.2 Variant Label Format

The variant label is shown in `"Option Name: Value"` format, separated by ` | ` for multi-option products:

| Product Options | Label Shown |
|---|---|
| Single option: Material = Marble | `Material: Marble` |
| Two options: Colour = Ivory, Size = S | `Colour: Ivory  |  Size: S` |
| Default Title only | Hidden (no label rendered) |

### 5.3 Card States

| State | Behaviour |
|---|---|
| Default | Image, title, price, variant label, "Add to Cart" button (black) |
| Sold out | "Sold out" button (grey, disabled) — no ATC possible |
| Loading | Spinner on button, button disabled during AJAX request |
| Success | Button text changes briefly, cart badge updates |

### 5.4 Closing the Card

The card can be closed by:
- Clicking the X button
- Pressing `Escape`
- Clicking anywhere outside the card (outside click detection)
- Tapping the backdrop (mobile)

On close, focus returns to the hotspot button that opened the card.

---

## 6. Shop Entire Room Documentation

### 6.1 How It Works

The "Shop Entire Room" button collects all enabled hotspot products in the section and adds the correct variant of each available product to the cart in a single AJAX batch request.

### 6.2 Variant Selection for Shop All

When a hotspot has **Is Variant Specific** enabled, the `data-variant-id` is used for Shop All. Otherwise, the first available variant is used:

```
For each hotspot button in the section:
  ├── Parse data-product-json
  ├── Read data-variant-specific and data-variant-id
  └── resolveVariant(variants, isVariantSpecific, variantId)
        ├── isVariantSpecific=true  → find variant by ID
        │     └── fallback to first available if ID not found
        └── isVariantSpecific=false → first available variant
```

### 6.3 Scenario Handling

| Scenario | Result |
|---|---|
| All products available | All added; green success message |
| Partial — some sold out | Available products added; green + amber message |
| All sold out | No request made; red warning message |
| Product deleted / fetch failed | Silently skipped; does not abort batch |
| API / network error | Error message shown; no cart update |

### 6.4 User Message Reference

| Condition | Colour | Message |
|---|---|---|
| All added | Green | "All N product(s) were added to cart successfully." |
| Partial success | Green + Red | "N products added. / N sold-out product(s) skipped." |
| All sold out | Red | "No products were added — all products are currently sold out." |
| API error | Red | API error message or "Something went wrong. Please try again." |

Messages auto-clear after **5 seconds**.

---

## 7. Variant-Specific Hotspot Configuration

### 7.1 Requirement

> **From Arshiya:**
> Add an "Is Variant Specific?" checkbox in hotspot settings. When enabled, display a Variant ID field for manual input. Use the configured Variant ID for Add to Cart and Shop Entire Room actions instead of the product's first available variant. If disabled, continue using the existing variant selection logic.

### 7.2 Implementation

**Schema (shop-by-room.liquid):**
```json
{
  "type": "checkbox",
  "id": "is_variant_specific",
  "label": "Is Variant Specific?",
  "default": false,
  "info": "Enable to manually specify a variant for this hotspot."
},
{
  "type": "text",
  "id": "variant_id",
  "label": "Variant ID",
  "info": "Only used when Is Variant Specific is enabled. Get the ID from: Admin → Products → click product → click variant → copy the number at the end of the URL."
}
```

**Liquid (hotspot button attributes):**
```liquid
data-variant-specific="{{ block.settings.is_variant_specific }}"
data-variant-id="{{ block.settings.variant_id | strip | default: '' }}"
```

**JavaScript (`resolveVariant` helper):**
```js
function resolveVariant(variants, isVariantSpecific, variantId) {
  if (isVariantSpecific && variantId) {
    var id = parseInt(variantId, 10);
    var found = variants.find(function (v) { return v.id === id; });
    if (found) return { variant: found, error: null };
    return { variant: null, error: 'Variant ID ' + variantId + ' not found.' };
  }
  var first = variants.find(function (v) { return v.available; }) || variants[0] || null;
  return { variant: first, error: null };
}
```

### 7.3 How to Find a Variant ID

1. Go to Shopify Admin → **Products**
2. Click the product
3. Scroll to **Variants**, click on the specific variant
4. Copy the number at the end of the URL:
   `https://admin.shopify.com/store/{store}/products/{product-id}/variants/**123456789**`
5. Paste this number into the **Variant ID** field in the hotspot block settings

### 7.4 Behaviour Summary

| is_variant_specific | variant_id | Popup shows | ATC adds | Shop All adds |
|---|---|---|---|---|
| `false` | (ignored) | First available variant | First available variant | First available per hotspot |
| `true` | Valid ID | Specific variant | Specific variant | Specific variant |
| `true` | Invalid / missing ID | First available variant | First available variant | First available variant |

---

## 8. Accessibility Documentation

### 8.1 ARIA Implementation

| Element | ARIA |
|---|---|
| `<section>` | `aria-label="Shop By Room"` |
| Room image wrapper | `aria-label` from image alt or section title |
| Hotspot `<button>` | `aria-label="View {title}"`, `aria-haspopup="dialog"`, `aria-expanded="false/true"` |
| Popup card | `role="dialog"`, `aria-modal="true"`, `aria-labelledby="sbr-card-title"`, `tabindex="-1"` |
| Close button | `aria-label` from `accessibility.close` locale key |
| ATC button | `aria-label` updates to "Sold out" or "Add to cart" |
| Status `<p>` | `aria-live="assertive"`, `aria-atomic="true"` |
| Decorative SVGs | `aria-hidden="true"` |

### 8.2 Focus Management

| Action | Focus Behaviour |
|---|---|
| Card opens | Focus moves to `.sbr-card` (tabindex="-1") |
| Card closes (any method) | Focus returns to the hotspot button that opened it |
| Escape key | Card closes |

### 8.3 Keyboard Navigation

| Key | Action |
|---|---|
| `Tab` | Navigate focusable elements |
| `Enter` / `Space` | Activate hotspot or buttons |
| `Escape` | Close popup card |

---

## 9. Responsive Behavior

### 9.1 Breakpoints

| Breakpoint | Scope |
|---|---|
| ≤750px | Mobile room image shown; hotspot mobile positions applied; popup centres in viewport with backdrop; section header stacks vertically; hotspot 26px; card compact styles |
| ≤480px | Hotspot 22px; further card padding reduction |

### 9.2 Desktop (>750px)

| Element | Behaviour |
|---|---|
| Hotspot | 34px diameter, 16px icon |
| Popup | Adjacent to hotspot (right → flip left → centre), position: absolute inside section, scrolls with page |
| Backdrop | Hidden |

### 9.3 Mobile (≤750px)

| Element | Behaviour |
|---|---|
| Hotspot | 26px (≤750px) or 22px (≤480px) |
| Popup | position: fixed, centred in viewport, z-index: 99999 |
| Backdrop | Full-screen dim + blur, position: fixed, z-index: 99998 |
| Card image | `aspect-ratio: 16/9` |
| Card width | `calc(100vw - 48px)`, max 300px |

### 9.4 Scroll Containment

On desktop, the popup card is `position: absolute` inside `.sbr-section` (`position: relative; z-index: 1`). The card scrolls with the section and never floats over the footer or other sections.

On mobile, the card is temporarily moved to `document.body` with `position: fixed` for correct viewport centring, then uses `z-index: 99999` to stack above the backdrop.

### 9.5 Resize While Card is Open

If the card is open and the viewport is resized (e.g. switching from desktop to mobile in browser DevTools), a `resize` event handler inside `SBRCard` automatically:

1. Re-evaluates whether the new viewport is desktop or mobile
2. Moves the card DOM node to the correct parent (`document.body` for mobile, `.sbr-section` for desktop)
3. Re-runs `_position()` so the card, backdrop visibility, and z-index are all recalculated for the new viewport size

This prevents the scenario where a card opened on desktop shows with no backdrop and wrong z-index after the viewport is narrowed to mobile width.

### 9.5 Responsive Image Handling

```html
<picture>
  <source media="(max-width: 750px)"
    srcset="mobile.jpg 375w, mobile.jpg 550w, mobile.jpg 750w"
    sizes="100vw">
  <img srcset="desktop.jpg 375w, ... 1780w"
       sizes="100vw" loading="eager" fetchpriority="high">
</picture>
```

---

## 10. Performance Optimizations

### 10.1 Zero-AJAX Popup Opens

Each hotspot button embeds the full product JSON in `data-product-json` at Liquid render time. On click, `JSON.parse()` is attempted first. AJAX fetch to `/products/{handle}.js` runs only if parsing fails. Results are cached in `_cache` map to prevent duplicate fetches.

### 10.2 RequestAnimationFrame for Positioning

`SBRCard._show()` wraps `_position()` in `requestAnimationFrame` so `offsetWidth`/`offsetHeight` are measured after the browser renders the card, avoiding stale 0-value reads.

### 10.3 Script Deduplication Guard

```liquid
{%- unless sbr_modal_rendered -%}
  {%- assign sbr_modal_rendered = true -%}
  <script>window.SBR_MONEY_FORMAT = ...;</script>
  <script src="{{ 'shop-by-room.js' | asset_url }}" defer></script>
{%- endunless -%}
```

When multiple Shop By Room sections exist on a page, the JS loads exactly once.

### 10.4 Event Listener Deduplication

```js
if (sectionEl.dataset.sbrBound) return;
sectionEl.dataset.sbrBound = '1';
```

Prevents duplicate listeners when Shopify Theme Editor fires `shopify:section:load`.

### 10.5 Single Card DOM Node

One `SBRCard` instance exists per page. Opening a hotspot re-populates the same DOM node. No create/destroy per click.

### 10.6 Debounced Resize Listener

```js
window.addEventListener('resize', function () {
  if (_posRafId) cancelAnimationFrame(_posRafId);
  _posRafId = requestAnimationFrame(applyHotspotPositions);
});
```

Hotspot position recalculation runs at most once per paint frame.

### 10.7 Deferred Script Loading

```html
<script src="{{ 'shop-by-room.js' | asset_url }}" defer></script>
```

`defer` prevents JS from blocking HTML parsing.

---

## 11. File Structure

### 11.1 File Inventory

| File | Role |
|---|---|
| `sections/shop-by-room.liquid` | Section entry point, Liquid data layer, schema |
| `assets/shop-by-room.js` | All JavaScript (IIFE, vanilla JS) |
| `assets/shop-by-room.css` | All styles (scoped `.sbr-*` namespace) |
| `tests/shop-by-room.test.js` | Jest unit tests for all pure functions |

### 11.2 `sections/shop-by-room.liquid`

- CSS injection + optional custom CSS
- Section HTML (`.sbr-section[data-sbr-section]`)
- Conditional header (title + Shop Entire Room button)
- `<picture>` responsive room image
- Hotspot loop: pre-capture JSON → `<button data-sbr-hotspot data-product-json="...">`
- `sbr_modal_rendered` guard for `window.SBR_I18N`, `window.SBR_MONEY_FORMAT`, and `shop-by-room.js`
- `{% schema %}` with all settings and block definitions

### 11.3 `assets/shop-by-room.js`

1. **Helpers** — `money`, `salePct`, `imgSized`, `imgSrc`, `swatchColor`, `isColorOption`, `resolveVariant`, `getOptionNames`, `getOptionValues`, `variantLabel`, `computeCardPosition`, `fetchProduct`, `syncCartBadge`
2. **Product cache** — `_cache` Map
3. **Wishlist helpers** — `wlGet`, `wlSet`, `wlSync`
4. **SBRCard class** — popup card lifecycle
5. **`initSection()`** — hotspot click handlers + Shop All
6. **`applyHotspotPositions()`** — desktop/mobile position switching at 750px
7. **`boot()`** — DOMContentLoaded entry point

### 11.4 `tests/shop-by-room.test.js`

53 Jest unit tests covering all pure helper functions:

| Group | Functions Tested |
|---|---|
| Money formatting | `money()` |
| Sale percentage | `salePct()` |
| Image utilities | `imgSized()`, `imgSrc()` |
| Colour swatches | `swatchColor()`, `isColorOption()` |
| Variant resolution | `resolveVariant()` |
| Option helpers | `getOptionNames()`, `getOptionValues()` |
| Variant label | `variantLabel()` |
| Card positioning | `computeCardPosition()` |

Run tests with:
```bash
cd tests
npx jest shop-by-room.test.js
```

---

## 12. QA Test Cases

### 12.1 Admin Configuration

| # | Test Case | Expected Result |
|---|---|---|
| A1 | Upload desktop room image | Image renders at full width |
| A2 | Upload mobile room image | Mobile image shown at ≤750px |
| A3 | No mobile image fallback | Desktop image used on mobile |
| A4 | Full-width section | Image stretches edge to edge |
| A5 | Section heading | Heading appears above image |
| A6 | Hide Shop Entire Room | Button not rendered |
| A7 | Custom button label | New label shown on button |
| A8 | Custom CSS | CSS applies within section |
| A9 | Hotspot icon style: Plus | Plus icon on all dots |
| A10 | Hotspot icon style: Dot | Filled circle on all dots |

### 12.2 Hotspot Configuration

| # | Test Case | Expected Result |
|---|---|---|
| H1 | Add hotspot block | Dot appears at 50%, 50% |
| H2 | Adjust X/Y sliders | Dot moves in real-time |
| H3 | Set hotspot colour | Dot background changes |
| H4 | Add tooltip label | Label shows on hover |
| H5 | Disable hotspot | Dot hidden from storefront |
| H6 | Enable mobile position | Dot moves to mobile coords at ≤750px |
| H7 | Hotspot without product | Dot not rendered |
| H8 | Enable Is Variant Specific | Variant ID field appears in settings |
| H9 | Valid Variant ID set | Popup shows that specific variant |
| H10 | Invalid Variant ID set | Falls back to first available variant |

### 12.3 Popup Card

| # | Test Case | Expected Result |
|---|---|---|
| P1 | Click hotspot | Card opens with correct product |
| P2 | Card content | Image, title, price, compare price, variant label all shown |
| P3 | Variant label format | Shows "Option: Value" format |
| P4 | Close via X button | Card closes, focus returns to hotspot |
| P5 | Close via Escape | Card closes |
| P6 | Close via outside click | Card closes |
| P7 | Multiple hotspot clicks | Each opens correct product |
| P8 | Card does not overflow viewport | No scroll or clipping at any screen size |
| P9 | Desktop — card appears right of hotspot | Positioned adjacent, not centred |
| P10 | Desktop — card flips left | When right side would overflow |
| P11 | Scroll page (desktop) | Card scrolls with section, stays within it |
| P12 | Mobile — card centres in viewport | Backdrop visible, card centred |
| P13 | Sold out variant | Button shows "Sold out", disabled |

### 12.4 Add to Cart (Popup)

| # | Test Case | Expected Result |
|---|---|---|
| C1 | Add to cart | Item added; cart badge increments |
| C2 | Loading state | Spinner shown, button disabled |
| C3 | Success feedback | Cart badge updates |
| C4 | Add sold-out product | Button disabled, "Sold out" shown |
| C5 | API error | Error shown |

### 12.5 Variant-Specific Configuration

| # | Test Case | Expected Result |
|---|---|---|
| VS1 | is_variant_specific=false | First available variant used |
| VS2 | is_variant_specific=true + valid ID | Specific variant shown in popup and added to cart |
| VS3 | is_variant_specific=true + invalid ID | First available variant used as fallback |
| VS4 | Variant-specific in Shop All | Correct variant added by Shop All |
| VS5 | Variant-specific + sold out variant | Sold out state shown; skipped in Shop All |

### 12.6 Shop Entire Room

| # | Test Case | Expected Result |
|---|---|---|
| SA1 | All products available | All added; green success message |
| SA2 | One product sold out | Available added; green + red message |
| SA3 | All sold out | No request; red warning |
| SA4 | Loading state | Spinner on button, disabled |
| SA5 | Status clears | Message disappears after 5 seconds |
| SA6 | Variant-specific hotspot in batch | Correct variant ID sent to cart |
| SA7 | Cart badge updates | Badge increments correctly |

### 12.7 Mobile Testing

| # | Device | Test | Expected Result |
|---|---|---|---|
| MOB1 | iPhone SE 375px | Hotspots tappable | Correct mobile positions, 26px dots |
| MOB2 | iPhone 14 390px | Popup opens | Centred in viewport with backdrop |
| MOB3 | iPad 768px | Hotspot size | 26px dots |
| MOB4 | 750px | Image swap | Mobile image shown (if uploaded) |
| MOB5 | Any mobile | Scroll page | Popup not visible when scrolled away |
| MOB6 | Any mobile | Popup z-index | Card above backdrop; backdrop above page content |

### 12.8 Accessibility Testing

| # | Test | Expected Result |
|---|---|---|
| ACC1 | Tab to hotspot | Focus visible |
| ACC2 | Enter to open popup | Card opens |
| ACC3 | Escape to close | Card closes, focus returns to hotspot |
| ACC4 | Screen reader — card title | Card title announced on open |
| ACC5 | ARIA roles | `role="dialog"`, `aria-modal="true"` |
| ACC6 | Decorative icons | `aria-hidden="true"` on all SVGs |

---

## 13. Known Limitations

| # | Limitation | Impact | Workaround |
|---|---|---|---|
| L1 | Variant ID field is type `text`, not `number` | Admin does not validate numeric input | JavaScript uses `parseInt()` — non-numeric input falls back gracefully |
| L2 | Inline product JSON grows with large variant counts | Very large products increase HTML payload | No current mitigation; consider lazy loading for >50 variants |
| L3 | `ann_wishlist` localStorage key is theme-specific | Wishlist won't work if the theme uses a different key | Update the key constant in `wlGet`/`wlSet` to match the theme |
| L4 | `annUpdateWlBadge()` may not exist on all theme versions | Wishlist badge won't update | `typeof` guard already implemented; badge silently skips |
| L5 | No server-side inventory check on popup open | A product may show as available but go out of stock before cart add | Shopify cart API returns an error; popup shows the error message |
| L6 | Single card DOM node shared across multiple sections | Opening a hotspot in Section B while Section A card is open closes Section A's card | Intended behaviour — only one card visible at a time |

---

## 14. Future Enhancements

| # | Enhancement | Priority | Description |
|---|---|---|---|
| F1 | **Analytics events** | High | Fire `view_item` and `add_to_cart` GA4/pixel events from popup interactions |
| F2 | **`prefers-reduced-motion`** | High | Disable pulse animation and card fade for motion-sensitive users |
| F3 | **Product label badge** | Medium | Show "Sale" / "New" / "Sold Out" badge on hotspot dot based on product tags |
| F4 | **Colour swatch rendering** | Medium | Render colour variant options as visual swatches in the popup |
| F5 | **Real-time inventory check** | Medium | Re-check variant availability via AJAX when popup opens |
| F6 | **Video room image support** | Medium | Allow the room image to be an MP4 video for lifestyle loops |
| F7 | **Touch swipe gallery** | Medium | Swipe left/right on mobile popup image |
| F8 | **Multiple room layouts per page** | Low | Carousel of multiple rooms within one section |
| F9 | **Recently viewed integration** | Low | Log hotspot-viewed products to the theme's recently viewed list |
| F10 | **Quantity selector in popup** | Low | Allow customer to set quantity before ATC in the popup card |
| F11 | **Metaobject support (future)** | Low | If reusable room layouts across multiple pages are needed, reintroduce `room_layout` metaobject mode |

---

*End of Documentation*

---

**Document maintained by:** Codilar Technologies Pvt Ltd
**Last updated:** June 2026
**For questions or amendments contact:** ragavi.e@codilar.com
