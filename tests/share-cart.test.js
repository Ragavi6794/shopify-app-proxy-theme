/**
 * @jest-environment jsdom
 *
 * share-cart.test.js
 * End-to-end unit tests for the REAL assets/share-cart.js (no re-implementation).
 * The actual source is evaluated inside a jsdom window with fetch / alert /
 * clipboard stubbed, then driven through every documented scenario:
 *   - Scenario 1 (address OFF) -> Shopify cart permalink
 *   - Scenario 2 (address ON)  -> POST payload to the App Proxy + token link
 *   - empty cart, copy/share, advanced cart fidelity, modal validation.
 * Requirements traced to SHARE-CART-IMPLEMENTATION.md sections 1, 5, 6, 11.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(
  path.join(__dirname, '..', 'assets', 'share-cart.js'),
  'utf8'
);

/* ------------------------------------------------------------------ */
/* Harness                                                            */
/* ------------------------------------------------------------------ */

const ORIGIN = 'http://localhost'; // jsdom default window.location.origin

function mount(opts) {
  opts = opts || {};
  const include = opts.includeAddress ? 'true' : 'false';
  const proxy = opts.proxy || '/apps/cart-share';
  document.body.innerHTML =
    '<div class="share-cart" data-share-cart data-include-address="' +
    include +
    '" data-proxy-path="' +
    proxy +
    '">' +
    '<button type="button" class="share-cart__cta" data-share-cart-open>Share Cart</button>' +
    '</div>';
}

// Evaluate the IIFE in the jsdom window scope (boot() runs immediately and
// binds the click handler to the already-mounted button).
function loadScript() {
  window.eval(SRC);
}

// Let queued microtasks/promises settle (cart fetch -> branch -> modal, etc.)
function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function clickOpen() {
  document.querySelector('[data-share-cart-open]').dispatchEvent(
    new window.MouseEvent('click', { bubbles: true })
  );
}

function jsonResponse(body, ok) {
  return Promise.resolve({
    ok: ok !== false,
    json: () => Promise.resolve(body),
  });
}

const CART = {
  items: [
    {
      variant_id: 111,
      quantity: 2,
      properties: { Engraving: 'JD', _bundle_id: 'B1' },
      selling_plan_allocation: { selling_plan: { id: 55 } },
    },
    { variant_id: 222, quantity: 1, properties: {} },
  ],
  note: 'Birthday gift',
  attributes: { gift_wrap: 'yes' },
};

beforeEach(() => {
  document.body.innerHTML = '';
  window.fetch = jest.fn();
  window.alert = jest.fn();
  // Force the clipboard branch (no native share in this env).
  delete window.navigator.share;
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: jest.fn(() => Promise.resolve()) },
  });
});

/* ================================================================== */
/* Bootstrapping / gating                                             */
/* ================================================================== */

describe('bootstrap', () => {
  test('does nothing when no [data-share-cart] root is present (safe global load)', () => {
    document.body.innerHTML = '<div>unrelated</div>';
    expect(() => loadScript()).not.toThrow();
    expect(document.querySelector('.sc-modal__overlay')).toBeNull();
  });

  test('binds exactly one open handler (re-init guard via data-scInit)', async () => {
    mount({ includeAddress: false });
    loadScript();
    loadScript(); // second boot() must not double-bind
    window.fetch.mockReturnValue(jsonResponse(CART));
    clickOpen();
    await flush();
    // A double-bind would open two overlays.
    expect(document.querySelectorAll('.sc-modal__overlay')).toHaveLength(1);
  });
});

/* ================================================================== */
/* Scenario 1 - cart permalink (address OFF)  [spec 1, 5]             */
/* ================================================================== */

describe('Scenario 1 - permalink (address OFF)', () => {
  beforeEach(() => {
    mount({ includeAddress: false });
    loadScript();
  });

  test('reads /cart.js and builds /cart/{v}:{q},... ?storefront=true', async () => {
    window.fetch.mockReturnValue(jsonResponse(CART));
    clickOpen();
    await flush();

    expect(window.fetch).toHaveBeenCalledWith(
      '/cart.js',
      expect.objectContaining({ headers: { Accept: 'application/json' } })
    );
    const link = document.querySelector('[data-sc-link]');
    expect(link).not.toBeNull();
    expect(link.value).toBe(ORIGIN + '/cart/111:2,222:1?storefront=true');
  });

  test('does NOT hit any backend / proxy in Scenario 1', async () => {
    window.fetch.mockReturnValue(jsonResponse(CART));
    clickOpen();
    await flush();
    expect(window.fetch).toHaveBeenCalledTimes(1); // only /cart.js
  });

  test('empty cart is blocked with a message and no link', async () => {
    window.fetch.mockReturnValue(jsonResponse({ items: [] }));
    clickOpen();
    await flush();
    expect(window.alert).toHaveBeenCalled();
    expect(document.querySelector('[data-sc-link]')).toBeNull();
  });

  test('Copy button copies the permalink to the clipboard', async () => {
    window.fetch.mockReturnValue(jsonResponse(CART));
    clickOpen();
    await flush();

    document.querySelector('[data-sc-copy]').dispatchEvent(
      new window.MouseEvent('click', { bubbles: true })
    );
    await flush();
    expect(window.navigator.clipboard.writeText).toHaveBeenCalledWith(
      ORIGIN + '/cart/111:2,222:1?storefront=true'
    );
  });
});

/* ================================================================== */
/* Scenario 2 - token URL + address  [spec 1, 6, 11]                 */
/* ================================================================== */

describe('Scenario 2 - token link (address ON)', () => {
  beforeEach(() => {
    mount({ includeAddress: true });
    loadScript();
  });

  async function openAddressModal() {
    window.fetch.mockReturnValueOnce(jsonResponse(CART));
    clickOpen();
    await flush();
  }

  function fillAddress(values) {
    Object.keys(values).forEach((id) => {
      const el = document.getElementById('sc-' + id);
      if (el) el.value = values[id];
    });
  }

  function submitAddress() {
    document.querySelector('[data-sc-form]').dispatchEvent(
      new window.Event('submit', { bubbles: true, cancelable: true })
    );
  }

  test('first opens the address modal (after reading the cart)', async () => {
    await openAddressModal();
    expect(document.querySelector('[data-sc-form]')).not.toBeNull();
    expect(document.querySelector('[data-sc-link]')).toBeNull(); // not yet
  });

  test('REQUIRED fields are first name, address1, city, zip (spec 6)', async () => {
    await openAddressModal();
    expect(document.getElementById('sc-firstName').required).toBe(true);
    expect(document.getElementById('sc-address1').required).toBe(true);
    expect(document.getElementById('sc-city').required).toBe(true);
    expect(document.getElementById('sc-zip').required).toBe(true);
    // Optional fields must NOT be required.
    expect(document.getElementById('sc-lastName').required).toBe(false);
    expect(document.getElementById('sc-province').required).toBe(false);
    expect(document.getElementById('sc-country').required).toBe(false);
    expect(document.getElementById('sc-phone').required).toBe(false);
  });

  test('POSTs full payload to {proxy}/create with items + address', async () => {
    await openAddressModal();
    window.fetch.mockReturnValueOnce(
      jsonResponse({ ok: true, token: 'abc123token' })
    );

    fillAddress({
      firstName: 'John',
      lastName: 'Doe',
      address1: '123 Street',
      city: 'Bangalore',
      province: 'Karnataka',
      zip: '560001',
      country: 'India',
      phone: '9876543210',
    });
    submitAddress();
    await flush();

    const call = window.fetch.mock.calls.find((c) =>
      String(c[0]).endsWith('/apps/cart-share/create')
    );
    expect(call).toBeTruthy();
    expect(call[1].method).toBe('POST');
    const body = JSON.parse(call[1].body);

    expect(body.shippingAddress).toEqual({
      firstName: 'John',
      lastName: 'Doe',
      address1: '123 Street',
      city: 'Bangalore',
      province: 'Karnataka',
      zip: '560001',
      country: 'India',
      phone: '9876543210',
    });
    expect(body.note).toBe('Birthday gift');
    expect(body.attributes).toEqual({ gift_wrap: 'yes' });
  });

  test('preserves line item properties, _bundle keys and sellingPlanId', async () => {
    await openAddressModal();
    window.fetch.mockReturnValueOnce(
      jsonResponse({ ok: true, token: 't' })
    );
    fillAddress({ firstName: 'A', address1: 'B', city: 'C', zip: 'D' });
    submitAddress();
    await flush();

    const call = window.fetch.mock.calls.find((c) =>
      String(c[0]).endsWith('/create')
    );
    const body = JSON.parse(call[1].body);
    expect(body.items).toEqual([
      {
        variantId: 111,
        quantity: 2,
        properties: { Engraving: 'JD', _bundle_id: 'B1' },
        sellingPlanId: 55,
      },
      { variantId: 222, quantity: 1 }, // empty properties omitted, no plan
    ]);
  });

  test('shows the token share link on success', async () => {
    await openAddressModal();
    window.fetch.mockReturnValueOnce(
      jsonResponse({ ok: true, token: 'abc123token' })
    );
    fillAddress({ firstName: 'A', address1: 'B', city: 'C', zip: 'D' });
    submitAddress();
    await flush();

    const link = document.querySelector('[data-sc-link]');
    expect(link).not.toBeNull();
    expect(link.value).toBe(ORIGIN + '/apps/cart-share/abc123token');
  });

  test('only trimmed/non-empty address fields are sent (no empty PII keys)', async () => {
    await openAddressModal();
    window.fetch.mockReturnValueOnce(jsonResponse({ ok: true, token: 't' }));
    fillAddress({
      firstName: '  John  ',
      address1: '123 Street',
      city: 'BLR',
      zip: '560001',
      lastName: '   ', // whitespace only -> dropped
    });
    submitAddress();
    await flush();

    const call = window.fetch.mock.calls.find((c) =>
      String(c[0]).endsWith('/create')
    );
    const body = JSON.parse(call[1].body);
    expect(body.shippingAddress.firstName).toBe('John'); // trimmed
    expect('lastName' in body.shippingAddress).toBe(false);
  });

  test('surfaces a backend error without showing a link', async () => {
    await openAddressModal();
    window.fetch.mockReturnValueOnce(
      jsonResponse({ ok: false, error: 'boom' }, false)
    );
    fillAddress({ firstName: 'A', address1: 'B', city: 'C', zip: 'D' });
    submitAddress();
    await flush();

    expect(document.querySelector('[data-sc-link]')).toBeNull();
    const status = document.querySelector('.sc-status');
    expect(status.textContent).toMatch(/boom/i);
  });

  test('empty cart is blocked before the address modal opens', async () => {
    window.fetch.mockReturnValueOnce(jsonResponse({ items: [] }));
    clickOpen();
    await flush();
    expect(window.alert).toHaveBeenCalled();
    expect(document.querySelector('[data-sc-form]')).toBeNull();
  });
});

/* ================================================================== */
/* i18n - user-facing strings come from injected SHARE_CART_I18N      */
/* (CLAUDE.md mandatory rule + spec 3 "theme injects SHARE_CART_I18N") */
/* ================================================================== */

describe('i18n (injected SHARE_CART_I18N)', () => {
  test('result modal uses injected strings when provided', async () => {
    window.SHARE_CART_I18N = {
      copy_link: 'COPIAR',
      empty_cart: 'CART VACIO',
    };
    mount({ includeAddress: false });
    loadScript();
    window.fetch.mockReturnValue(jsonResponse(CART));
    clickOpen();
    await flush();

    expect(document.querySelector('[data-sc-copy]').textContent).toBe('COPIAR');
    delete window.SHARE_CART_I18N;
  });

  test('falls back to English when no i18n is injected', async () => {
    delete window.SHARE_CART_I18N;
    mount({ includeAddress: false });
    loadScript();
    window.fetch.mockReturnValue(jsonResponse(CART));
    clickOpen();
    await flush();
    expect(document.querySelector('[data-sc-copy]').textContent).toBe('Copy');
  });
});
