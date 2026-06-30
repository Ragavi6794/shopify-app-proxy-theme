/* ================================================================
   shop-by-room.js  --  Shop By Room  |  PDP Quick-View Modal
   Vanilla JS, no dependencies. ASCII-only.
   ================================================================ */
(function () {
  'use strict';

  /* ----------------------------------------------------------------
     1.  Utilities
  ---------------------------------------------------------------- */
  const $ = (sel, ctx) => (ctx || document).querySelector(sel);
  const $$ = (sel, ctx) => Array.prototype.slice.call((ctx || document).querySelectorAll(sel));

  /* i18n strings injected by Liquid into window.SBR_I18N */
  var i18n = window.SBR_I18N || {};
  var T_ADD_TO_CART = i18n.addToCart || 'Add To Cart';
  var T_SOLD_OUT    = i18n.soldOut   || 'Sold Out';
  var T_CLOSE       = i18n.close     || 'Close';

  /* Money formatter -- uses window.SBR_MONEY_FORMAT injected by Liquid */
  function money(cents) {
    const fmt = window.SBR_MONEY_FORMAT || '${{amount}}';
    if (window.Shopify && typeof window.Shopify.formatMoney === 'function') {
      return window.Shopify.formatMoney(cents, fmt);
    }
    const amount = (cents / 100).toFixed(2);
    return fmt
      .replace('{{amount}}', amount)
      .replace('{{amount_no_decimals}}', String(Math.round(cents / 100)))
      .replace('{{amount_with_comma_separator}}', amount.replace('.', ','))
      .replace('{{amount_no_decimals_with_comma_separator}}', String(Math.round(cents / 100)));
  }

  /* Discount % */
  function salePct(price, compare) {
    if (!compare || compare <= price) return 0;
    return Math.round(((compare - price) / compare) * 100);
  }

  /* Shopify image URL resizer */
  function imgSized(src, size) {
    if (!src) return '';
    return src.replace(/(\.[^.?]+)(\?|$)/, '_' + size + '$1$2');
  }

  /* Normalise a raw image src (object or string) */
  function imgSrc(raw) {
    if (!raw) return '';
    if (typeof raw === 'string') return raw.split('?')[0];
    if (raw.src) return raw.src.split('?')[0];
    return '';
  }

  /* CSS color name detection -- for swatch background */
  const CSS_COLORS = {
    red:'#e74c3c', rose:'#e74c3c', pink:'#e91e8c', coral:'#ff6b6b',
    orange:'#ff8c00', yellow:'#f1c40f', gold:'#ffd700', lime:'#7ed321',
    green:'#27ae60', teal:'#1abc9c', mint:'#a8e6cf', cyan:'#00bcd4',
    blue:'#2980b9', navy:'#1a237e', indigo:'#3f51b5', violet:'#8e44ad',
    purple:'#9b59b6', lavender:'#b39ddb', brown:'#795548', tan:'#d2b48c',
    beige:'#f5f0e8', cream:'#fffdd0', ivory:'#fffff0', white:'#ffffff',
    grey:'#9e9e9e', gray:'#9e9e9e', charcoal:'#455a64', black:'#111111',
    silver:'#bdc3c7', nude:'#d4a07a', camel:'#c19a6b', khaki:'#c3b091',
    denim:'#1560bd', mustard:'#ffdb58', rust:'#b7410e', burgundy:'#800020',
    maroon:'#800000', olive:'#808000', sage:'#bcb88a', mauve:'#e0b0ff'
  };

  function swatchColor(val) {
    const key = val.toLowerCase().replace(/[^a-z]/g, '');
    for (const k in CSS_COLORS) {
      if (key.indexOf(k) !== -1) return CSS_COLORS[k];
    }
    return null;
  }

  function isColorOption(name) {
    const n = name.toLowerCase();
    return n === 'color' || n === 'colour' || n === 'shade' || n === 'finish';
  }

  /* ----------------------------------------------------------------
     2.  Product data fetching + caching
  ---------------------------------------------------------------- */
  const _cache = Object.create(null);

  function fetchProduct(handle) {
    if (_cache[handle]) return Promise.resolve(_cache[handle]);
    return fetch('/products/' + encodeURIComponent(handle) + '.js', {
      headers: { Accept: 'application/json' }
    }).then(function (r) {
      if (!r.ok) throw new Error('Product not found (' + r.status + ')');
      return r.json();
    }).then(function (data) {
      _cache[handle] = data;
      return data;
    });
  }

  /* Normalise options array -- API returns plain strings */
  function getOptionNames(product) {
    return (product.options || [])
      .map(function (o) { return typeof o === 'object' ? o.name : String(o); })
      .filter(function (n) {
        const lc = n.toLowerCase();
        return lc !== 'title' && lc !== 'default title';
      });
  }

  /* Get unique values for option at index idx from variants */
  function getOptionValues(product, idx) {
    const seen = Object.create(null);
    const vals = [];
    product.variants.forEach(function (v) {
      const val = v['option' + (idx + 1)];
      if (val && val.toLowerCase() !== 'default title' && !seen[val]) {
        seen[val] = true;
        vals.push(val);
      }
    });
    return vals;
  }

  /* ----------------------------------------------------------------
     3.  Cart AJAX
  ---------------------------------------------------------------- */
  function cartCount() {
    return fetch('/cart.js', { cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (c) { return c.item_count || 0; })
      .catch(function () { return null; });
  }

  /* ----------------------------------------------------------------
     resolveVariant
     isVariantSpecific: boolean — only look up when true
     variantId:         string/number — the configured variant ID
     Returns { variant, error } where error is null on success.
  ---------------------------------------------------------------- */
  function resolveVariant(variants, isVariantSpecific, variantId) {
    if (!isVariantSpecific) return { variant: null, error: null };
    if (!Array.isArray(variants) || !variants.length) return { variant: null, error: 'no_variants' };

    var id = parseInt(variantId, 10);
    if (!id) return { variant: null, error: 'invalid_id' };

    var found = variants.find(function (v) { return v.id === id; });
    if (!found)        return { variant: null, error: 'not_found' };
    if (!found.available) return { variant: found,  error: 'sold_out' };

    return { variant: found, error: null };
  }

  function syncCartBadge() {
    cartCount().then(function (count) {
      if (count === null) return;
      const display = count < 100 ? String(count) : '99+';

      /* Annabelle theme badges */
      const d = document.getElementById('ann-cart-count');
      const m = document.getElementById('ann-mob-cart-count');
      if (d) d.textContent = display;
      if (m) m.textContent = display;

      /* Dispatch Annabelle event */
      document.dispatchEvent(new CustomEvent('cart:updated', {
        bubbles: true, detail: { cart: { item_count: count } }
      }));

      /* Dawn fallback */
      const bubble = document.getElementById('cart-icon-bubble');
      if (bubble) {
        let spans = bubble.querySelectorAll('.cart-count-bubble');
        if (!spans.length) {
          const sp = document.createElement('span');
          sp.setAttribute('aria-hidden', 'true');
          sp.className = 'cart-count-bubble';
          bubble.appendChild(sp);
          spans = [sp];
        }
        spans[0].textContent = display;
      }
    });
  }

  /* ----------------------------------------------------------------
     4.  Wishlist (Annabelle theme integration)
  ---------------------------------------------------------------- */
  const WL_KEY = 'ann_wishlist';

  function wlGet() {
    try { return JSON.parse(localStorage.getItem(WL_KEY) || '[]'); }
    catch (e) { return []; }
  }
  function wlSet(arr) { localStorage.setItem(WL_KEY, JSON.stringify(arr)); }
  function wlHas(pid) {
    return wlGet().some(function (i) { return String(i) === String(pid) || (i && String(i.id) === String(pid)); });
  }
  function wlAdd(pid) {
    if (!wlHas(pid)) { const a = wlGet(); a.push(pid); wlSet(a); }
  }
  function wlRemove(pid) {
    wlSet(wlGet().filter(function (i) { return String(i) !== String(pid) && !(i && String(i.id) === String(pid)); }));
  }
  function wlSync() {
    if (typeof window.annUpdateWlBadge === 'function') window.annUpdateWlBadge();
    document.dispatchEvent(new CustomEvent('ann:wishlist:updated', { bubbles: true }));
    const count = wlGet().length;
    const bd = document.getElementById('ann-wl-badge');
    const bm = document.getElementById('ann-mob-wl-badge');
    if (bd) { bd.textContent = count; bd.classList.toggle('has-items', count > 0); }
    if (bm) { bm.textContent = count; bm.style.display = count > 0 ? 'flex' : 'none'; }
  }

  /* ================================================================
     5.  SBRCard — compact hotspot popup card
  ================================================================ */
  function SBRCard() {
    var self = this;
    this._variantId   = null;
    this._triggerBtn  = null;
    this._resizeRaf   = null;
    this._build();

    /* Stop ALL card-internal clicks from bubbling to the document-level
       outside-click handler. Without this, a click inside the card (the X,
       the title link, anywhere) bubbles through to the hotspot pin sitting
       underneath the card and re-opens it. Delegated on the card node so it
       survives the re-parenting done in open(). */
    self.card.addEventListener('click', function (e) {
      e.stopPropagation();
      if (e.target.closest('.sbr-card__close')) {
        e.preventDefault();
        self.close();
      }
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') self.close(); });
    document.addEventListener('click', function (e) {
      if (!self.card.classList.contains('is-open')) return;
      if (e.target.closest('.sbr-card__close')) return;
      if (!self.card.contains(e.target) && !e.target.closest('[data-sbr-hotspot]')) self.close();
    });

    /* Re-position + re-parent card when viewport is resized (e.g. desktop → mobile in devtools).
       Without this, a card opened on desktop stays position:absolute with no backdrop on mobile. */
    window.addEventListener('resize', function () {
      if (!self.card.classList.contains('is-open') || !self._triggerBtn) return;
      if (self._resizeRaf) cancelAnimationFrame(self._resizeRaf);
      self._resizeRaf = requestAnimationFrame(function () {
        var isMobile     = window.innerWidth <= 750;
        var sectionEl    = self._triggerBtn.closest('[data-sbr-section]') || document.body;
        var targetParent = isMobile ? document.body : sectionEl;
        if (targetParent !== self._sectionEl) {
          targetParent.appendChild(self.card);
          self._sectionEl = targetParent;
        }
        self._position(self._triggerBtn);
      });
    });
  }

  SBRCard.prototype._build = function () {
    /* Backdrop — shown on mobile behind the card */
    var bd = document.createElement('div');
    bd.id        = 'sbr-card-backdrop';
    bd.className = 'sbr-card-backdrop';
    document.body.appendChild(bd);
    this.backdrop = bd;

    var el = document.createElement('div');
    el.id        = 'sbr-card';
    el.className = 'sbr-card';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'sbr-card-title');
    el.setAttribute('tabindex', '-1');
    el.innerHTML =
      '<button class="sbr-card__close" id="sbr-card-close" type="button" aria-label="' + T_CLOSE + '">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">'
      + '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>'
      + '<div class="sbr-card__img-wrap"><img class="sbr-card__img" src="" alt=""></div>'
      + '<div class="sbr-card__body">'
      + '<a class="sbr-card__title" id="sbr-card-title" target="_blank" rel="noopener"></a>'
      + '<div class="sbr-card__price-row">'
      + '<span class="sbr-card__price"></span>'
      + '<span class="sbr-card__compare"></span>'
      + '</div>'
      + '<div class="sbr-card__options"></div>'
      + '<p class="sbr-card__opt-err" hidden></p>'
      + '<button class="sbr-card__atc" id="sbr-card-atc" type="button">'
      + '<span class="sbr-spinner" aria-hidden="true"></span>'
      + '<span class="sbr-card__atc-text">' + T_ADD_TO_CART + '</span>'
      + '</button>'
      + '</div>';
    /* Card is moved into the section element on open() so it scrolls with the page */
    document.body.appendChild(el);
    this.card = el;
    this._sectionEl = null;

    var atcBtn = document.getElementById('sbr-card-atc');
    var self   = this;
    atcBtn.addEventListener('click', function () { self._addToCart(atcBtn); });
    /* Close when backdrop clicked */
    bd.addEventListener('click', function () { self.close(); });
  };

  SBRCard.prototype.open = function (btn) {
    var raw               = btn.dataset.productJson;
    var isVariantSpecific = btn.dataset.variantSpecific === 'true';
    var variantId         = btn.dataset.variantId || '';
    var product           = null;
    if (raw) { try { product = JSON.parse(raw); } catch (e) {} }

    /* Desktop: card sits inside the section (position:absolute, scrolls with page).
       Mobile:   card moves to document.body (position:fixed, centred in viewport,
                 above the backdrop which is also on body). */
    var sectionEl  = btn.closest('[data-sbr-section]') || document.body;
    var isMobile   = window.innerWidth <= 750;
    var targetParent = isMobile ? document.body : sectionEl;
    if (targetParent !== this._sectionEl) {
      targetParent.appendChild(this.card);
      this._sectionEl = targetParent;
    }

    if (product) {
      this._populate(product, isVariantSpecific, variantId);
      this._show(btn);
    } else {
      var self = this;
      fetchProduct(btn.dataset.productHandle).then(function (p) {
        if (p) { self._populate(p, isVariantSpecific, variantId); self._show(btn); }
      });
    }
    if (this._triggerBtn) this._triggerBtn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-expanded', 'true');
    this._triggerBtn = btn;
  };

  SBRCard.prototype._populate = function (product, isVariantSpecific, variantId) {
    var variants = Array.isArray(product.variants) ? product.variants : [];

    /* Resolve variant: use configured ID if variant-specific mode is on */
    var resolved = resolveVariant(variants, isVariantSpecific, variantId);
    var chosen   = resolved.variant;
    if (!chosen) chosen = variants.find(function (v) { return v.available; }) || variants[0];

    this._variantId = chosen ? chosen.id : null;
    var soldOut     = !chosen || chosen.available === false;

    /* Image — prefer variant image */
    var cardImg = '';
    if (chosen && chosen.featured_image) {
      cardImg = (chosen.featured_image.src || '') + '';
    } else if (product.featured_image) {
      cardImg = (product.featured_image.src || product.featured_image) + '';
    } else if (product.images && product.images[0]) {
      cardImg = (product.images[0].src || product.images[0]) + '';
    }
    if (cardImg && cardImg.indexOf('?') === -1) cardImg += '?width=440';
    var imgEl = this.card.querySelector('.sbr-card__img');
    imgEl.src = cardImg;
    imgEl.alt = product.title || '';

    /* Title — links to the PDP in a new tab */
    var titleEl = this.card.querySelector('.sbr-card__title');
    titleEl.textContent = product.title || '';
    titleEl.href = product.url || ('/products/' + (product.handle || ''));

    /* Show selected variant as "Option Name: Value" pairs */
    var optWrap = this.card.querySelector('.sbr-card__options');
    optWrap.innerHTML = '';
    var isSingleVar = variants.length === 1 && variants[0].title === 'Default Title';
    if (!isSingleVar && chosen) {
      var optNames = Array.isArray(product.options) ? product.options : [];
      var optVals  = [chosen.option1, chosen.option2, chosen.option3];
      var parts    = [];
      optNames.forEach(function (name, i) {
        var val = optVals[i];
        if (val && val !== 'Default Title') {
          parts.push(name + ': ' + val);
        }
      });
      /* Fallback: if options array missing, show raw variant title */
      if (!parts.length && chosen.title && chosen.title !== 'Default Title') {
        parts.push(chosen.title);
      }
      if (parts.length) {
        var varLabel = document.createElement('p');
        varLabel.className   = 'sbr-card__var-label';
        varLabel.textContent = parts.join('  |  ');
        optWrap.appendChild(varLabel);
      }
    }

    /* Price */
    var price   = chosen ? chosen.price : 0;
    var compare = chosen ? (chosen.compare_at_price || 0) : 0;
    this.card.querySelector('.sbr-card__price').textContent = money(price);
    var cmpEl = this.card.querySelector('.sbr-card__compare');
    if (compare && compare > price) {
      cmpEl.textContent   = money(compare);
      cmpEl.style.display = '';
    } else {
      cmpEl.textContent   = '';
      cmpEl.style.display = 'none';
    }

    /* ATC */
    var atcBtn  = document.getElementById('sbr-card-atc');
    var atcText = atcBtn.querySelector('.sbr-card__atc-text');
    atcBtn.classList.remove('is-loading');
    atcBtn.disabled     = soldOut;
    atcText.textContent = soldOut ? T_SOLD_OUT : T_ADD_TO_CART;

    /* Hide error */
    var errEl = this.card.querySelector('.sbr-card__opt-err');
    if (errEl) errEl.hidden = true;
  };

  SBRCard.prototype._show = function (btn) {
    var self = this;
    this.card.classList.add('is-open');
    /* rAF ensures the browser has rendered the card so offsetWidth/Height are real */
    requestAnimationFrame(function () {
      self._position(btn);
      self.card.focus();
    });
  };

  SBRCard.prototype._position = function (btn) {
    var vw    = window.innerWidth;
    var vh    = window.innerHeight;
    var pad   = 12; /* min gap from section edges */
    var gap   = 14; /* gap between pin and card */

    /* Enforce a max-height so card never exceeds 80 % of viewport */
    var maxH = Math.floor(vh * 0.80);
    this.card.style.maxHeight = maxH + 'px';
    this.card.style.overflowY = 'auto';

    var cardW = this.card.offsetWidth  || 260;
    var cardH = Math.min(this.card.offsetHeight || 300, maxH);

    var left, top;

    if (vw <= 750) {
      /* Mobile: card is on document.body, position:fixed, centred in viewport.
         z-index 99999 puts it above the backdrop (99998). */
      this.card.style.position = 'fixed';
      this.card.style.zIndex   = '99999';
      left = (vw - cardW) / 2;
      top  = (vh - cardH) / 2;
      left = Math.max(pad, Math.min(left, vw - cardW - pad));
      top  = Math.max(pad, Math.min(top,  vh - cardH - pad));
      this.card.style.left = left + 'px';
      this.card.style.top  = top  + 'px';
      this.backdrop.classList.add('is-open');
      return;
    }

    /* Desktop: card is position:absolute inside the section — section-relative coords */
    this.card.style.position = 'absolute';
    this.card.style.zIndex   = '';          /* reset to CSS value (200) */
    this.backdrop.classList.remove('is-open');

    var btnRect     = btn.getBoundingClientRect();
    var sectionEl   = this._sectionEl || btn.closest('[data-sbr-section]') || document.body;
    var sectionRect = sectionEl.getBoundingClientRect();

    /* Horizontal: right of pin preferred, flip left, centre as fallback */
    var btnRightAbs = btnRect.right  - sectionRect.left;
    var btnLeftAbs  = btnRect.left   - sectionRect.left;
    var secW        = sectionEl.offsetWidth;

    if (btnRightAbs + gap + cardW <= secW - pad) {
      left = btnRightAbs + gap;                        /* right of pin */
    } else if (btnLeftAbs - gap - cardW >= pad) {
      left = btnLeftAbs - gap - cardW;                 /* left of pin */
    } else {
      left = (secW - cardW) / 2;                       /* centre fallback */
    }

    /* Vertical: align card centre with pin centre, section-relative */
    var btnTopAbs  = btnRect.top  - sectionRect.top  + sectionEl.scrollTop;
    var secH       = sectionEl.offsetHeight;
    top = btnTopAbs + btnRect.height / 2 - cardH / 2;

    /* Clamp within section */
    left = Math.max(pad, Math.min(left, secW - cardW - pad));
    top  = Math.max(pad, Math.min(top,  secH - cardH - pad));

    this.card.style.left = left + 'px';
    this.card.style.top  = top  + 'px';
  };

  SBRCard.prototype._addToCart = function (atcBtn) {
    if (!this._variantId) return;
    var self    = this;
    var atcText = atcBtn.querySelector('.sbr-card__atc-text');
    atcBtn.disabled = true;
    atcBtn.classList.add('is-loading');

    fetch('/cart/add.js', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ items: [{ id: self._variantId, quantity: 1 }] })
    }).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok) throw new Error(d.description || 'Could not add to cart');
        return d;
      });
    }).then(function () {
      atcBtn.classList.remove('is-loading');
      atcText.textContent = 'Added!';
      syncCartBadge();
      setTimeout(function () {
        atcText.textContent = T_ADD_TO_CART;
        atcBtn.disabled     = false;
      }, 1500);
    }).catch(function (err) {
      atcBtn.classList.remove('is-loading');
      atcText.textContent = err.message || 'Error';
      setTimeout(function () {
        atcText.textContent = T_ADD_TO_CART;
        atcBtn.disabled     = false;
      }, 2000);
    });
  };

  SBRCard.prototype.close = function () {
    this.card.classList.remove('is-open');
    this.card.style.left      = '';
    this.card.style.top       = '';
    this.card.style.maxHeight = '';
    this.card.style.overflowY = '';
    this.card.style.position  = '';
    this.card.style.zIndex    = '';
    this.backdrop.classList.remove('is-open');
    if (this._triggerBtn) {
      this._triggerBtn.setAttribute('aria-expanded', 'false');
      this._triggerBtn = null;
    }
  };

  /* ================================================================
     8.  Section initialisation (hotspots + Shop All)
  ================================================================ */
  var _card = null;

  function getCard() {
    if (!_card) _card = new SBRCard();
    return _card;
  }

  function initSection(sectionEl) {
    if (sectionEl.dataset.sbrBound) return;
    sectionEl.dataset.sbrBound = '1';

    $$('[data-product-handle]', sectionEl).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var card = getCard();
        /* The pin's "+" icon rotates into an "x" while its card is open, so a
           second click on the SAME pin must close the card (toggle), not
           re-open it. Clicking a different pin switches to that product. */
        if (card.card.classList.contains('is-open') && card._triggerBtn === btn) {
          card.close();
        } else {
          card.open(btn);
        }
      });
    });

    const shopAllBtn = $('[data-sbr-shop-all]', sectionEl);
    const statusEl   = $('[data-sbr-shop-all-status]', sectionEl);

    if (shopAllBtn) {
      shopAllBtn.addEventListener('click', function () {

        /* ── Collect hotspot buttons with their admin-configured variant IDs ── */
        var hotspotEntries = $$('[data-product-handle]', sectionEl)
          .filter(function (b) { return !!b.dataset.productHandle; })
          .map(function (b) {
            return {
              handle:           b.dataset.productHandle,
              inlineJson:       b.dataset.productJson || '',
              isVariantSpecific: b.dataset.variantSpecific === 'true',
              variantId:        b.dataset.variantId || ''
            };
          });

        if (!hotspotEntries.length) return;

        function setStatus(msg, type) {
          if (!statusEl) return;
          statusEl.textContent = msg;
          statusEl.className = 'sbr-shop-all-status' + (type ? ' is-' + type : '');
        }

        shopAllBtn.disabled = true;
        shopAllBtn.classList.add('is-loading');
        setStatus('Checking products…', '');

        /* ── Resolve each product (inline JSON first, AJAX fallback) ── */
        var productPromises = hotspotEntries.map(function (entry) {
          if (entry.inlineJson) {
            try {
              var p = JSON.parse(entry.inlineJson);
              if (p && p.id && Array.isArray(p.variants)) {
                _cache[p.handle] = p;
                return Promise.resolve({ entry: entry, product: p });
              }
            } catch (e) { /* fall through to fetch */ }
          }
          return fetchProduct(entry.handle)
            .then(function (p) { return { entry: entry, product: p }; })
            .catch(function () { return { entry: entry, product: null }; });
        });

        Promise.all(productPromises).then(function (results) {

          var items   = [];   /* cart line items to add          */
          var skipped = [];   /* product titles that were skipped */

          results.forEach(function (r) {
            var entry   = r.entry;
            var product = r.product;
            var title   = (product && product.title) ? product.title : entry.handle;

            if (!product || !Array.isArray(product.variants) || !product.variants.length) {
              skipped.push(title);
              return;
            }

            var variants = product.variants;

            if (entry.isVariantSpecific) {
              /* ── Variant-specific mode: use exactly the configured variant ID ── */
              var resolved = resolveVariant(variants, true, entry.variantId);

              if (resolved.error === 'invalid_id') {
                skipped.push(title + ' (no variant ID entered)');
              } else if (resolved.error === 'not_found') {
                skipped.push(title + ' (variant ID does not belong to this product)');
              } else if (resolved.error === 'sold_out') {
                skipped.push(title + ' – ' + resolved.variant.title + ' (sold out)');
              } else if (resolved.variant) {
                items.push({ id: resolved.variant.id, quantity: 1 });
              } else {
                skipped.push(title + ' (variant could not be resolved)');
              }
            } else {
              /* ── Default mode: use first available variant ── */
              var firstAvail = variants.find(function (v) { return v.available === true; });
              if (firstAvail) {
                items.push({ id: firstAvail.id, quantity: 1 });
              } else {
                skipped.push(title + ' (all variants sold out)');
              }
            }
          });

          /* ── All products skipped ── */
          if (!items.length) {
            setStatus('All products are out of stock.', 'warning');
            setTimeout(function () { setStatus('', ''); }, 5000);
            shopAllBtn.disabled = false;
            shopAllBtn.classList.remove('is-loading');
            return;
          }

          setStatus('Adding ' + items.length + ' item' + (items.length > 1 ? 's' : '') + ' to cart…', '');

          return fetch('/cart/add.js', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ items: items })
          }).then(function (r) {
            return r.json().then(function (data) {
              if (!r.ok) throw new Error(data.description || data.message || 'Could not add items to cart.');
              return data;
            });
          }).then(function () {
            syncCartBadge();
            var addedTxt = items.length + ' product' + (items.length > 1 ? 's' : '') + ' added to cart';
            if (skipped.length === 0) {
              /* All added → "3 products added to cart." */
              setStatus(addedTxt + '.', 'success');
            } else {
              /* Partial → "2 products added to cart, 1 out of stock." */
              setStatus(addedTxt + ', ' + skipped.length + ' out of stock.', 'warning');
            }
            setTimeout(function () { setStatus('', ''); }, 5000);
            shopAllBtn.disabled = false;
            shopAllBtn.classList.remove('is-loading');
          });

        }).catch(function (err) {
          setStatus(err.message || 'Something went wrong. Please try again.', 'error');
          setTimeout(function () { setStatus('', ''); }, 5000);
          shopAllBtn.disabled = false;
          shopAllBtn.classList.remove('is-loading');
        });
      });
    }
  }

  /* ================================================================
     8.  Responsive hotspot repositioning
         Reads data-x-desktop/y-desktop on >750px,
         data-x-mobile/y-mobile on <=750px.
  ================================================================ */
  var _posRafId = null;

  function applyHotspotPositions() {
    var isMobile = window.innerWidth <= 750;
    $$('[data-sbr-hotspot]').forEach(function (btn) {
      var x = isMobile
        ? (btn.dataset.xMobile !== undefined ? btn.dataset.xMobile : btn.dataset.xDesktop)
        : btn.dataset.xDesktop;
      var y = isMobile
        ? (btn.dataset.yMobile !== undefined ? btn.dataset.yMobile : btn.dataset.yDesktop)
        : btn.dataset.yDesktop;
      if (x !== undefined) btn.style.left = x + '%';
      if (y !== undefined) btn.style.top  = y + '%';
    });
  }

  function onResizePositions() {
    if (_posRafId) cancelAnimationFrame(_posRafId);
    _posRafId = requestAnimationFrame(function () {
      applyHotspotPositions(); /* re-apply pin % positions */
      /* Reposition open card after resize so it never overflows */
      if (_card && _card.card.classList.contains('is-open') && _card._triggerBtn) {
        _card._position(_card._triggerBtn);
      }
    });
  }

  /* ================================================================
     9.  Boot + theme editor re-init
  ================================================================ */
  function boot() {
    $$('[data-sbr-section]').forEach(function (sec) {
      initSection(sec);
    });
    applyHotspotPositions();
    window.addEventListener('resize', onResizePositions);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  document.addEventListener('shopify:section:load', function (e) {
    const sec = e.target && e.target.querySelector('[data-sbr-section]');
    if (sec) { delete sec.dataset.sbrBound; initSection(sec); applyHotspotPositions(); }
  });

})();
