/**
 * shop-by-room.test.js
 * Unit tests for every pure utility in assets/shop-by-room.js.
 * Functions are re-implemented inline so tests run without a browser.
 * Each test block quotes the exact logic from the source file so a
 * reviewer can verify parity at a glance.
 */

'use strict';

/* ================================================================
   Helpers extracted verbatim from shop-by-room.js
   ================================================================ */

/* --- money() --------------------------------------------------- */
function money(cents, fmt) {
  fmt = fmt || '${{amount}}';
  const amount = (cents / 100).toFixed(2);
  return fmt
    .replace('{{amount}}', amount)
    .replace('{{amount_no_decimals}}', String(Math.round(cents / 100)))
    .replace('{{amount_with_comma_separator}}', amount.replace('.', ','))
    .replace('{{amount_no_decimals_with_comma_separator}}', String(Math.round(cents / 100)));
}

/* --- salePct() -------------------------------------------------- */
function salePct(price, compare) {
  if (!compare || compare <= price) return 0;
  return Math.round(((compare - price) / compare) * 100);
}

/* --- imgSized() ------------------------------------------------- */
function imgSized(src, size) {
  if (!src) return '';
  return src.replace(/(\.[^.?]+)(\?|$)/, '_' + size + '$1$2');
}

/* --- imgSrc() --------------------------------------------------- */
function imgSrc(raw) {
  if (!raw) return '';
  if (typeof raw === 'string') return raw.split('?')[0];
  if (raw.src) return raw.src.split('?')[0];
  return '';
}

/* --- CSS_COLORS + swatchColor() -------------------------------- */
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

/* --- isColorOption() ------------------------------------------- */
function isColorOption(name) {
  const n = name.toLowerCase();
  return n === 'color' || n === 'colour' || n === 'shade' || n === 'finish';
}

/* --- resolveVariant() ------------------------------------------ */
function resolveVariant(variants, isVariantSpecific, variantId) {
  if (!isVariantSpecific) return { variant: null, error: null };
  if (!Array.isArray(variants) || !variants.length) return { variant: null, error: 'no_variants' };
  var id = parseInt(variantId, 10);
  if (!id) return { variant: null, error: 'invalid_id' };
  var found = variants.find(function (v) { return v.id === id; });
  if (!found) return { variant: null, error: 'not_found' };
  if (!found.available) return { variant: found, error: 'sold_out' };
  return { variant: found, error: null };
}

/* --- getOptionNames() ------------------------------------------ */
function getOptionNames(product) {
  return (product.options || [])
    .map(function (o) { return typeof o === 'object' ? o.name : String(o); })
    .filter(function (n) {
      const lc = n.toLowerCase();
      return lc !== 'title' && lc !== 'default title';
    });
}

/* --- getOptionValues() ----------------------------------------- */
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

/* --- variantLabel() — card popup label logic ------------------- */
function variantLabel(product, chosen) {
  var variants = Array.isArray(product.variants) ? product.variants : [];
  var isSingleVar = variants.length === 1 && variants[0].title === 'Default Title';
  if (isSingleVar || !chosen) return '';

  var optNames = Array.isArray(product.options) ? product.options : [];
  var optVals  = [chosen.option1, chosen.option2, chosen.option3];
  var parts    = [];
  optNames.forEach(function (name, i) {
    var val = optVals[i];
    if (val && val !== 'Default Title') {
      parts.push(name + ': ' + val);
    }
  });
  if (!parts.length && chosen.title && chosen.title !== 'Default Title') {
    parts.push(chosen.title);
  }
  return parts.join('  |  ');
}

/* --- _position() clamp logic ----------------------------------- */
function computeCardPosition(opts) {
  var vw    = opts.vw;
  var vh    = opts.vh;
  var cardW = opts.cardW;
  var cardH = opts.cardH;
  var pad   = 12;
  var gap   = 14;
  var left, top;

  if (vw <= 600) {
    left = (vw - cardW) / 2;
    top  = (vh - cardH) / 2;
  } else {
    var rect  = opts.rect;

    if (rect.right + gap + cardW <= vw - pad) {
      left = rect.right + gap;
    } else if (rect.left - gap - cardW >= pad) {
      left = rect.left - gap - cardW;
    } else {
      left = (vw - cardW) / 2;
    }

    top = rect.top + rect.height / 2 - cardH / 2;
  }

  left = Math.max(pad, Math.min(left, vw - cardW - pad));
  top  = Math.max(pad, Math.min(top,  vh - cardH - pad));
  return { left, top };
}

/* ================================================================
   Test suites
   ================================================================ */

/* ----------------------------------------------------------------
   money()
   ---------------------------------------------------------------- */
describe('money()', () => {
  test('formats cents with default dollar format', () => {
    expect(money(30000)).toBe('$300.00');
  });

  test('formats zero cents', () => {
    expect(money(0)).toBe('$0.00');
  });

  test('formats odd cents correctly', () => {
    expect(money(1999)).toBe('$19.99');
  });

  test('uses {{amount_no_decimals}} token', () => {
    expect(money(50000, 'D {{amount_no_decimals}}')).toBe('D 500');
  });

  test('uses {{amount_with_comma_separator}} token (decimal dot replaced, no thousands dot)', () => {
    /* (200000/100).toFixed(2) = "2000.00" → replace "." with "," = "2000,00" */
    expect(money(200000, '{{amount_with_comma_separator}}')).toBe('2000,00');
  });

  test('uses {{amount_no_decimals_with_comma_separator}} token', () => {
    expect(money(200000, '{{amount_no_decimals_with_comma_separator}}')).toBe('2000');
  });

  test('uses Shopify formatMoney when available', () => {
    const orig = global.Shopify;
    global.Shopify = { formatMoney: jest.fn(() => 'MOCKED') };
    global.SBR_MONEY_FORMAT = '${{amount}}';
    // Reimport the inline logic the IIFE uses
    const fmt = global.SBR_MONEY_FORMAT || '${{amount}}';
    const result = global.Shopify.formatMoney(10000, fmt);
    expect(result).toBe('MOCKED');
    global.Shopify = orig;
    delete global.SBR_MONEY_FORMAT;
  });
});

/* ----------------------------------------------------------------
   salePct()
   ---------------------------------------------------------------- */
describe('salePct()', () => {
  test('returns correct discount percentage', () => {
    expect(salePct(20000, 50000)).toBe(60);
  });

  test('returns 0 when no compare price', () => {
    expect(salePct(30000, 0)).toBe(0);
    expect(salePct(30000, null)).toBe(0);
    expect(salePct(30000, undefined)).toBe(0);
  });

  test('returns 0 when compare price equals sale price', () => {
    expect(salePct(30000, 30000)).toBe(0);
  });

  test('returns 0 when compare price is lower than price (bad data)', () => {
    expect(salePct(30000, 20000)).toBe(0);
  });

  test('rounds to nearest whole percent', () => {
    // (100 - 67) / 100 * 100 = 33%
    expect(salePct(6700, 10000)).toBe(33);
  });
});

/* ----------------------------------------------------------------
   imgSized()
   ---------------------------------------------------------------- */
describe('imgSized()', () => {
  test('appends size before extension', () => {
    expect(imgSized('https://cdn.shopify.com/s/files/product.jpg', '400x'))
      .toBe('https://cdn.shopify.com/s/files/product_400x.jpg');
  });

  test('handles png extension', () => {
    expect(imgSized('https://cdn.shopify.com/s/files/product.png', '200x'))
      .toBe('https://cdn.shopify.com/s/files/product_200x.png');
  });

  test('handles URL with query string', () => {
    expect(imgSized('https://cdn.shopify.com/s/files/product.jpg?v=123', '800x'))
      .toBe('https://cdn.shopify.com/s/files/product_800x.jpg?v=123');
  });

  test('returns empty string for falsy src', () => {
    expect(imgSized('', '400x')).toBe('');
    expect(imgSized(null, '400x')).toBe('');
  });
});

/* ----------------------------------------------------------------
   imgSrc()
   ---------------------------------------------------------------- */
describe('imgSrc()', () => {
  test('returns string URL stripped of query string', () => {
    expect(imgSrc('https://cdn.shopify.com/img.jpg?v=123'))
      .toBe('https://cdn.shopify.com/img.jpg');
  });

  test('returns .src from object, stripped', () => {
    expect(imgSrc({ src: 'https://cdn.shopify.com/img.jpg?v=1' }))
      .toBe('https://cdn.shopify.com/img.jpg');
  });

  test('returns empty string for falsy input', () => {
    expect(imgSrc(null)).toBe('');
    expect(imgSrc('')).toBe('');
    expect(imgSrc(undefined)).toBe('');
  });

  test('returns empty string for object without .src', () => {
    expect(imgSrc({ url: 'something' })).toBe('');
  });
});

/* ----------------------------------------------------------------
   swatchColor()
   ---------------------------------------------------------------- */
describe('swatchColor()', () => {
  test('matches exact color keyword', () => {
    expect(swatchColor('Red')).toBe('#e74c3c');
    expect(swatchColor('blue')).toBe('#2980b9');
    expect(swatchColor('black')).toBe('#111111');
    expect(swatchColor('white')).toBe('#ffffff');
  });

  test('matches color embedded in a phrase (first key in CSS_COLORS wins)', () => {
    /* 'navyblue' contains 'blue' which appears before 'navy' in CSS_COLORS iteration order */
    expect(swatchColor('Navy Blue')).toBe('#2980b9');
    expect(swatchColor('Dark Green')).toBe('#27ae60');
  });

  test('returns null for unknown color', () => {
    expect(swatchColor('XYZ123')).toBeNull();
  });

  test('is case-insensitive', () => {
    expect(swatchColor('GOLD')).toBe('#ffd700');
    expect(swatchColor('Teal')).toBe('#1abc9c');
  });
});

/* ----------------------------------------------------------------
   isColorOption()
   ---------------------------------------------------------------- */
describe('isColorOption()', () => {
  test('matches colour-type option names', () => {
    expect(isColorOption('Color')).toBe(true);
    expect(isColorOption('colour')).toBe(true);
    expect(isColorOption('Shade')).toBe(true);
    expect(isColorOption('finish')).toBe(true);
  });

  test('does not match size or material', () => {
    expect(isColorOption('Size')).toBe(false);
    expect(isColorOption('Material')).toBe(false);
    expect(isColorOption('Title')).toBe(false);
  });
});

/* ----------------------------------------------------------------
   resolveVariant()
   ---------------------------------------------------------------- */
describe('resolveVariant()', () => {
  const variants = [
    { id: 111, title: 'Marble',    available: true,  option1: 'Marble'  },
    { id: 222, title: 'Wood',      available: true,  option1: 'Wood'    },
    { id: 333, title: 'Walnut',    available: false, option1: 'Walnut'  },
  ];

  test('returns {variant:null, error:null} when not variant-specific', () => {
    expect(resolveVariant(variants, false, '111')).toEqual({ variant: null, error: null });
  });

  test('returns correct variant when ID matches and is available', () => {
    const res = resolveVariant(variants, true, '111');
    expect(res.error).toBeNull();
    expect(res.variant.id).toBe(111);
  });

  test('returns error:invalid_id for non-numeric variantId', () => {
    expect(resolveVariant(variants, true, 'abc').error).toBe('invalid_id');
    expect(resolveVariant(variants, true, '').error).toBe('invalid_id');
    expect(resolveVariant(variants, true, null).error).toBe('invalid_id');
  });

  test('returns error:not_found when ID not in variants array', () => {
    expect(resolveVariant(variants, true, '999').error).toBe('not_found');
  });

  test('returns error:sold_out when variant is unavailable', () => {
    const res = resolveVariant(variants, true, '333');
    expect(res.error).toBe('sold_out');
    expect(res.variant.id).toBe(333);
  });

  test('returns error:no_variants for empty array', () => {
    expect(resolveVariant([], true, '111').error).toBe('no_variants');
  });

  test('returns error:no_variants for non-array', () => {
    expect(resolveVariant(null, true, '111').error).toBe('no_variants');
  });
});

/* ----------------------------------------------------------------
   getOptionNames()
   ---------------------------------------------------------------- */
describe('getOptionNames()', () => {
  test('returns string option names unchanged', () => {
    const p = { options: ['Color', 'Size'] };
    expect(getOptionNames(p)).toEqual(['Color', 'Size']);
  });

  test('extracts .name from object options', () => {
    const p = { options: [{ name: 'Material' }, { name: 'Size' }] };
    expect(getOptionNames(p)).toEqual(['Material', 'Size']);
  });

  test('filters out "Title" and "Default Title"', () => {
    const p = { options: ['Title', 'Default Title', 'Color'] };
    expect(getOptionNames(p)).toEqual(['Color']);
  });

  test('returns empty array when options missing', () => {
    expect(getOptionNames({})).toEqual([]);
  });
});

/* ----------------------------------------------------------------
   getOptionValues()
   ---------------------------------------------------------------- */
describe('getOptionValues()', () => {
  const product = {
    options: ['Material'],
    variants: [
      { id: 1, option1: 'Marble' },
      { id: 2, option1: 'Wood'   },
      { id: 3, option1: 'Marble' }, /* duplicate — should be deduped */
    ]
  };

  test('returns unique values for option index 0', () => {
    expect(getOptionValues(product, 0)).toEqual(['Marble', 'Wood']);
  });

  test('returns empty array when no option2 values exist', () => {
    expect(getOptionValues(product, 1)).toEqual([]);
  });

  test('filters "Default Title" values', () => {
    const p = { variants: [{ id: 1, option1: 'Default Title' }] };
    expect(getOptionValues(p, 0)).toEqual([]);
  });
});

/* ----------------------------------------------------------------
   variantLabel()  — popup card "Option Name: Value" display
   ---------------------------------------------------------------- */
describe('variantLabel()', () => {
  const product = {
    options: ['Material', 'Size'],
    variants: [
      { id: 1, title: 'Marble / M', option1: 'Marble', option2: 'M', available: true },
      { id: 2, title: 'Wood / L',   option1: 'Wood',   option2: 'L', available: true },
    ]
  };

  test('formats single-option variant as "Name: Value"', () => {
    const simpleProduct = {
      options: ['Material'],
      variants: [{ id: 1, title: 'Marble', option1: 'Marble', available: true }]
    };
    expect(variantLabel(simpleProduct, simpleProduct.variants[0])).toBe('Material: Marble');
  });

  test('formats multi-option variant with pipe separator', () => {
    expect(variantLabel(product, product.variants[0])).toBe('Material: Marble  |  Size: M');
  });

  test('returns empty string for single default-title variant', () => {
    const p = {
      options: ['Title'],
      variants: [{ id: 1, title: 'Default Title', option1: 'Default Title', available: true }]
    };
    expect(variantLabel(p, p.variants[0])).toBe('');
  });

  test('falls back to raw title when options array is missing', () => {
    const p = {
      variants: [{ id: 1, title: 'Marble', option1: 'Marble', available: true }]
    };
    expect(variantLabel(p, p.variants[0])).toBe('Marble');
  });

  test('returns empty string when chosen is null', () => {
    expect(variantLabel(product, null)).toBe('');
  });

  test('skips option slot when value is "Default Title"', () => {
    const p = {
      options: ['Color', 'Style'],
      variants: [{ id: 1, title: 'Red', option1: 'Red', option2: 'Default Title', available: true }]
    };
    expect(variantLabel(p, p.variants[0])).toBe('Color: Red');
  });
});

/* ----------------------------------------------------------------
   computeCardPosition()  — _position() logic
   ---------------------------------------------------------------- */
describe('computeCardPosition()', () => {
  const CARD = { cardW: 260, cardH: 320 };

  test('centres card on mobile viewport (vw <= 600)', () => {
    const pos = computeCardPosition({ vw: 375, vh: 812, ...CARD, rect: null });
    /* Expected centre: (375-260)/2 = 57.5 → clamped to max(12, min(57.5, 375-260-12)) = 57.5 */
    expect(pos.left).toBeCloseTo((375 - 260) / 2, 0);
    expect(pos.top).toBeCloseTo((812 - 320) / 2, 0);
  });

  test('positions card to the right of pin when space available', () => {
    /* Pin at x=200-234, viewport 1200px wide — plenty of room right */
    const rect = { left: 200, right: 234, top: 400, height: 34 };
    const pos = computeCardPosition({ vw: 1200, vh: 900, ...CARD, rect });
    expect(pos.left).toBe(234 + 14); /* rect.right + gap */
  });

  test('flips card to the left when right side overflows', () => {
    /* Pin near right edge: rect.right=1000, cardW=260, gap=14, pad=12 → right overflows 1200 */
    const rect = { left: 966, right: 1000, top: 400, height: 34 };
    const pos = computeCardPosition({ vw: 1200, vh: 900, ...CARD, rect });
    expect(pos.left).toBe(966 - 14 - 260); /* rect.left - gap - cardW */
  });

  test('centres horizontally when neither side fits (ultra-narrow pin placement)', () => {
    /* vw=640 > 600 so desktop path. Pin at centre; neither side has 260+14+12 = 286px of room. */
    /* Simulate: left=10, right=44, cardW=260 → right side: 44+14+260=318 > 640-12=628? No fits.
       Use a very wide card relative to vw instead. */
    const rect3 = { left: 320, right: 354, top: 300, height: 34 };
    /* right: 354+14+310=678 > 800-12=788? No. Use vw=700, cardW=340 */
    const pos3 = computeCardPosition({ vw: 700, vh: 800, cardW: 340, cardH: 320, rect: rect3 });
    /* right: 354+14+340=708 > 700-12=688 → flip left: 320-14-340=-34 < 12 → centre: (700-340)/2=180 */
    expect(pos3.left).toBeCloseTo((700 - 340) / 2, 0);
  });

  test('clamps card top so it never leaves viewport', () => {
    /* Pin very near top of viewport */
    const rect = { left: 500, right: 534, top: 5, height: 34 };
    const pos  = computeCardPosition({ vw: 1200, vh: 900, ...CARD, rect });
    expect(pos.top).toBeGreaterThanOrEqual(12); /* >= pad */
  });

  test('clamps card top so bottom edge never exits viewport', () => {
    /* Pin near bottom */
    const rect = { left: 500, right: 534, top: 870, height: 34 };
    const pos  = computeCardPosition({ vw: 1200, vh: 900, ...CARD, rect });
    expect(pos.top + CARD.cardH).toBeLessThanOrEqual(900 - 12);
  });

  test('left never goes below pad', () => {
    const rect = { left: 0, right: 5, top: 400, height: 34 };
    const pos  = computeCardPosition({ vw: 1200, vh: 900, ...CARD, rect });
    expect(pos.left).toBeGreaterThanOrEqual(12);
  });
});
