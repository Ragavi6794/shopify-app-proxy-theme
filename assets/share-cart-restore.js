/* ============================================================
   Share Cart - restore flow (recipient landing).
   Runs on /apps/cart-share/<token>: fetches the stored cart,
   REPLACES the local cart with the shared items, restores note +
   attributes, then confirms any shared address.

   Cart restoration uses REPLACE behavior: the recipient's existing
   cart is cleared first, so they see exactly the shared cart. To use
   MERGE instead, remove the /cart/clear.js call in restoreCart().

   Vanilla JS, no dependencies, ASCII-only.
   ============================================================ */
(function () {
  'use strict';

  document.addEventListener('DOMContentLoaded', function () {
    var match = window.location.pathname.match(/\/apps\/cart-share\/([^\/?#]+)/);
    if (!match) return;

    var token = match[1];

    var i18n = window.SHARE_CART_I18N || {};
    var MSG_INVALID  = i18n.invalid || 'This share link is not valid.';
    var MSG_EXPIRED  = i18n.expired || 'This share link has expired.';
    var MSG_ERROR    = i18n.error || 'Something went wrong. Please try again.';
    var MSG_ADDRESS  = i18n.address_title || 'Delivery Address Included';
    var MSG_CONTINUE = i18n.continue_to_cart || 'Continue to Cart';
    var MSG_PARTIAL  = i18n.partial || 'Some items were unavailable and could not be added.';
    var MSG_NONE     = i18n.none_available || 'None of the shared items are available right now.';

    /* Full-page error (invalid / expired / network / nothing restorable). */
    function showError(message) {
      var wrap = document.createElement('div');
      wrap.style.cssText = 'max-width:480px;margin:80px auto;padding:0 20px;text-align:center;font-family:inherit;';

      var heading = document.createElement('p');
      heading.style.cssText = 'font-size:18px;margin:0 0 20px;';
      heading.textContent = message;

      var home = document.createElement('a');
      home.href = '/';
      home.textContent = 'Home';
      home.style.cssText = 'display:inline-block;padding:12px 24px;background:#008060;color:#fff;border-radius:6px;text-decoration:none;';

      wrap.appendChild(heading);
      wrap.appendChild(home);
      document.body.innerHTML = '';
      document.body.appendChild(wrap);
    }

    /* Overlay after a successful (or partial) restore: optional notice (e.g.
       partial restore), optional address block, then Continue to Cart.
       Address values are rendered via textContent only (no XSS). */
    function showConfirm(opts) {
      var notice = opts.notice;
      var address = opts.address;

      var overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;padding:16px;';

      var box = document.createElement('div');
      box.style.cssText = 'width:100%;max-width:480px;background:#fff;border-radius:10px;padding:28px 24px;font-family:inherit;';

      if (notice) {
        var n = document.createElement('p');
        n.style.cssText = 'margin:0 0 16px;font-size:14px;color:#9a6a00;background:#fff7e6;border:1px solid #ffe1a8;border-radius:6px;padding:10px 12px;';
        n.textContent = notice;
        box.appendChild(n);
      }

      if (address) {
        var title = document.createElement('h2');
        title.style.cssText = 'margin:0 0 16px;font-size:20px;';
        title.textContent = MSG_ADDRESS;
        box.appendChild(title);

        var lines = [
          [address.firstName, address.lastName].filter(Boolean).join(' '),
          address.address1,
          [address.city, address.province, address.zip].filter(Boolean).join(', '),
          address.country,
          address.phone
        ];
        lines.forEach(function (line) {
          if (!line) return;
          var p = document.createElement('p');
          p.style.cssText = 'margin:0 0 4px;font-size:14px;';
          p.textContent = line;
          box.appendChild(p);
        });
      }

      var cont = document.createElement('button');
      cont.type = 'button';
      cont.textContent = MSG_CONTINUE;
      cont.style.cssText = 'margin-top:20px;width:100%;padding:12px;font-size:14px;font-weight:600;color:#fff;background:#008060;border:0;border-radius:6px;cursor:pointer;';
      cont.addEventListener('click', function () { window.location.href = '/cart'; });
      box.appendChild(cont);

      overlay.appendChild(box);
      document.body.appendChild(overlay);
    }

    function addJson(body) {
      return fetch('/cart/add.js', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body)
      });
    }

    /* Fallback: add items one-by-one so a single unavailable line (out of
       stock / deleted variant) does not block the rest. Resolves with the
       count of lines successfully added. */
    function addItemsIndividually(items) {
      var added = 0;
      return items.reduce(function (chain, line) {
        return chain.then(function () {
          return addJson({ items: [line] })
            .then(function (r) { if (r && r.ok) added += 1; })
            .catch(function () { /* skip failed line */ });
        });
      }, Promise.resolve()).then(function () { return added; });
    }

    /* Fold the shared delivery address into cart attributes so it is APPLIED -
       it persists onto the cart and the resulting order on every Shopify plan
       (Plus and non-Plus alike), since the hosted checkout cannot be pre-filled
       from the storefront. Keys are namespaced "Shared Delivery *". */
    function addressAttributes(address) {
      if (!address) return {};
      var name = [address.firstName, address.lastName].filter(Boolean).join(' ');
      var locality = [address.city, address.province, address.zip].filter(Boolean).join(', ');
      var full = [address.address1, locality, address.country].filter(Boolean).join(', ');
      var attrs = {};
      if (name) attrs['Shared Delivery Name'] = name;
      if (full) attrs['Shared Delivery Address'] = full;
      if (address.phone) attrs['Shared Delivery Phone'] = address.phone;
      return attrs;
    }

    function restoreNoteAndAttributes(data) {
      var attributes = data.attributes || {};
      var addrAttrs = addressAttributes(data.shippingAddress);
      Object.keys(addrAttrs).forEach(function (k) { attributes[k] = addrAttrs[k]; });

      var hasNote = !!data.note;
      var hasAttrs = Object.keys(attributes).length;
      if (!hasNote && !hasAttrs) return Promise.resolve();
      return fetch('/cart/update.js', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ note: data.note || '', attributes: attributes })
      }).catch(function () { /* non-fatal */ });
    }

    function restoreCart(data) {
      var items = (data.items || []).map(function (i) {
        var line = { id: i.variantId, quantity: i.quantity };
        if (i.properties && Object.keys(i.properties).length) line.properties = i.properties;
        if (i.sellingPlanId) line.selling_plan = i.sellingPlanId; // subscriptions
        return line;
      });
      var total = items.length;

      if (!total) { window.location.href = '/cart'; return; }

      fetch('/cart/clear.js', { method: 'POST' })
        .then(function () { return addJson({ items: items }); })
        .then(function (r) {
          /* Bulk add is atomic: if any line is unavailable, Shopify adds NONE
             (422). Fall back to adding each line individually so the rest go in. */
          if (r.ok) return total;
          return addItemsIndividually(items);
        })
        .then(function (added) {
          return restoreNoteAndAttributes(data).then(function () { return added; });
        })
        .then(function (added) {
          if (added === 0) { showError(MSG_NONE); return; }
          var notice = added < total ? MSG_PARTIAL : '';
          if (data.shippingAddress || notice) {
            showConfirm({ notice: notice, address: data.shippingAddress });
          } else {
            window.location.href = '/cart';
          }
        })
        .catch(function () { showError(MSG_ERROR); });
    }

    fetch('/apps/cart-share/' + token, { headers: { Accept: 'application/json' } })
      .then(function (res) {
        if (res.status === 404) { showError(MSG_INVALID); return null; }
        if (res.status === 410) { showError(MSG_EXPIRED); return null; }
        if (!res.ok) throw new Error('fetch failed');
        return res.json();
      })
      .then(function (data) {
        if (!data) return;
        restoreCart(data);
      })
      .catch(function () {
        showError(MSG_ERROR);
      });
  });
})();
