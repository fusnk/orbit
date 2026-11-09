/*
 * Orbit website: the glass lens.
 *
 * A glass surface is modelled as a flat slab whose edge rounds over like the rim of a lens. Inside that rounded band
 * the surface tilts, so what sits under it is pulled in toward the middle; the steeper the tilt, the further it is
 * pulled. Each surface gets a small displacement map drawn from its own shape (red = sideways, green = up and down)
 * and an SVG filter that reads the page through it three times, each colour a little further than the last, so the
 * very edge splits into colour the way thick glass does.
 *
 * styles.css decides which surfaces are glass and how strong the lens is (--lens-bend, --lens-band, --lens-split,
 * --lens-blur, --lens-saturate). This file writes --lens (the filter) and data-lens="on". Only Chromium draws an SVG
 * filter inside backdrop-filter, so every other browser keeps the plain tinted blur from styles.css.
 */
(() => {
'use strict';

const SURFACES = '.bar, .look-dial, .playhead, .glass';
const MAX_MAP_SIDE = 640;          // the map is smooth, so it is drawn at most this big and stretched
const NS = 'http://www.w3.org/2000/svg';
const filters = new Map();         // key -> { id, node, users }
const owner = new WeakMap();       // element -> key
let defs = null;
let count = 0;

const num = (style, name, fallback) => {
  const v = parseFloat(style.getPropertyValue(name));
  return Number.isFinite(v) ? v : fallback;
};

// Signed distance from a point to the edge of a rounded rectangle centred on 0,0 (negative inside).
function edgeDistance(x, y, hw, hh, r) {
  const qx = Math.abs(x) - (hw - r), qy = Math.abs(y) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// The displacement map for one shape, as a PNG data URL.
function drawMap(w, h, radius, band) {
  const k = Math.min(1, MAX_MAP_SIDE / Math.max(w, h));
  const cw = Math.max(2, Math.round(w * k)), ch = Math.max(2, Math.round(h * k));
  const canvas = document.createElement('canvas');
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(cw, ch), px = img.data;
  const hw = w / 2, hh = h / 2, r = Math.min(radius, hw, hh), e = 0.75;
  for (let j = 0; j < ch; j++) {
    for (let i = 0; i < cw; i++) {
      const x = (i + 0.5) / k - hw, y = (j + 0.5) / k - hh;
      const depth = -edgeDistance(x, y, hw, hh, r);   // how far inside the edge
      let dx = 0, dy = 0;
      if (depth > 0 && depth < band) {
        // A quarter-circle rim: flat on top, steepening toward the edge. Normalised so the very edge pulls 1.
        const t = 1 - depth / band;
        const pull = Math.min(t / Math.sqrt(Math.max(1 - t * t, 0.04)), 5) / 5;
        const gx = edgeDistance(x + e, y, hw, hh, r) - edgeDistance(x - e, y, hw, hh, r);
        const gy = edgeDistance(x, y + e, hw, hh, r) - edgeDistance(x, y - e, hw, hh, r);
        const g = Math.hypot(gx, gy) || 1;
        dx = -gx / g * pull; dy = -gy / g * pull;   // read from further in
      }
      const o = (j * cw + i) * 4;
      px[o] = Math.round(128 + 127 * dx);
      px[o + 1] = Math.round(128 + 127 * dy);
      px[o + 2] = 128;
      px[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

function node(name, attrs, parent) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (parent) parent.append(n);
  return n;
}

// Keep one colour of the bent page.
const ONLY = {
  r: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
  g: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
  b: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
};

function buildFilter(id, w, h, o) {
  const f = node('filter', { id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
  node('feImage', { href: drawMap(w, h, o.radius, o.band), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' }, f);
  node('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: o.blur, edgeMode: 'duplicate', result: 'soft' }, f);
  ['r', 'g', 'b'].forEach((c, i) => {
    node('feDisplacementMap', { in: 'soft', in2: 'map', scale: o.bend * (1 + o.split * i), xChannelSelector: 'R', yChannelSelector: 'G', result: `d${c}` }, f);
    node('feColorMatrix', { in: `d${c}`, type: 'matrix', values: ONLY[c], result: `o${c}` }, f);
  });
  node('feComposite', { in: 'or', in2: 'og', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'rg' }, f);
  node('feComposite', { in: 'rg', in2: 'ob', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'rgb' }, f);
  node('feColorMatrix', { in: 'rgb', type: 'saturate', values: o.saturate }, f);
  return f;
}

function release(el) {
  const key = owner.get(el);
  if (!key) return;
  owner.delete(el);
  const f = filters.get(key);
  if (f && --f.users <= 0) { f.node.remove(); filters.delete(key); }
}

function fit(el) {
  const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
  if (w < 8 || h < 8 || w * h > 900000) { release(el); el.removeAttribute('data-lens'); return; }
  const s = getComputedStyle(el);
  const radius = Math.min(parseFloat(s.borderTopLeftRadius) || 0, w / 2, h / 2);
  const o = {
    radius,
    band: Math.max(4, Math.min(num(s, '--lens-band', 14), h / 2)),
    bend: num(s, '--lens-bend', 28),
    split: num(s, '--lens-split', 0.08),
    blur: num(s, '--lens-blur', 0.6),
    saturate: num(s, '--lens-saturate', 1.4),
  };
  const key = [w, h, Math.round(radius), o.band, o.bend, o.split, o.blur, o.saturate].join('/');
  if (owner.get(el) === key) return;
  release(el);
  let f = filters.get(key);
  if (!f) {
    if (!defs) {
      const svg = node('svg', { width: 0, height: 0, 'aria-hidden': 'true', focusable: 'false', style: 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none' });
      document.body.append(svg);
      defs = node('defs', {}, svg);
    }
    const id = `orbit-lens-${++count}`;
    try { f = { id, node: buildFilter(id, w, h, o), users: 0 }; } catch { return; }
    defs.append(f.node);
    filters.set(key, f);
  }
  f.users++;
  owner.set(el, key);
  el.style.setProperty('--lens', `url(#${f.id})`);
  el.dataset.lens = 'on';
}

function start() {
  const chromium = /Chrom(e|ium)\//.test(navigator.userAgent) && !/\bAndroid\b/.test(navigator.userAgent);
  const plain = matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active)');
  if (!chromium || plain.matches || typeof ResizeObserver !== 'function') return;
  // Sizes settle before a map is redrawn, so the bar shrinking on scroll redraws once, not every frame.
  const waiting = new Set();
  let timer = 0;
  const later = (el) => { waiting.add(el); clearTimeout(timer); timer = setTimeout(() => { waiting.forEach(fit); waiting.clear(); }, 140); };
  const sizes = new ResizeObserver((entries) => entries.forEach((e) => later(e.target)));
  document.querySelectorAll(SURFACES).forEach((el) => { fit(el); sizes.observe(el); });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
