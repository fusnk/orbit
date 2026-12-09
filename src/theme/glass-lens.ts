/**
 * The Glass Look's lens (glass.css), the same glass as Orbit's website. A floating surface is a flat slab whose
 * edge rounds over like the rim of a lens: inside that rounded band the surface tilts, so what's behind is pulled
 * in toward the middle, and the steeper the tilt the further. Each surface gets a small displacement map drawn
 * from its own shape (red = sideways, green = up and down) and an SVG filter that reads the backdrop through it
 * three times, each colour a little further than the last, so the very edge splits into colour as thick glass
 * does. Surfaces of the same size and shape share one filter.
 *
 * Only Chromium (WebView2) renders an SVG filter inside backdrop-filter, so elsewhere the plain frosted glass
 * stays. CSS decides where it goes and how strong it is, through tokens on the surface: --glass-lens-depth (0 is
 * off, which is how Reduce visual effects, the player and the accessibility settings turn it off; otherwise it
 * scales the bend), -bend (px the very edge pulls), -band (rim width, px), -split (how much further each colour
 * reads), -blur (frost, px) and -saturation. It writes --glass-lens on the surface and data-glass-lens.
 * The top bar has no lens: it is plain clear glass with no filter (glass.css), cheap to scroll under.
 *
 * The liquid glass material (glass.css, "Liquid glass") asks for a thicker slab with --glass-lens-profile: slab.
 * Its rim is min(44px, the short side / 3.5), never under 4px; a point d from the edge reads the backdrop from
 * 1.1 × rim × (1 - d / rim)^2.6 further in: hard at the very edge, where the scene folds back on itself, and easing
 * to nothing at the rim's inner edge. Its colour split reads red 15% further and blue 15% less than green. Its map
 * is drawn once per corner radius and rim as eight small tiles (four corners, four edges) laid over a flat middle,
 * so a surface that changes size only moves its tiles. The filter does no blur or saturation of its own: the
 * material's blur(), saturate() and brightness() come first in backdrop-filter and the lens last, so the colour
 * steps fold into one pass and the bend stays crisp. Each slab surface gets its own <svg> and filter id, and only
 * points at it once every tile has decoded (an undecoded feImage draws the backdrop without its blur).
 */

/** Surfaces that may carry the lens; glass.css gives each its depth. */
export const LENS_SURFACES = [
  '.button.glass',
  '.hero-content',
  '.toast',
  '.menu',
  '.quick-panel',
  '.alerts-panel',
  '.palette',
  '.genre-panel',
  '.settings-reset-dialog',
  '.drawer',
  '.mood-chip',
  '.home-spin',
  '.hover-info',
  '.settings-profile',
  '.settings-search',
  '.settings-nav',
].join(', ');

export type LensShape = {
  width: number;
  height: number;
  /** Corner radius in CSS pixels. */
  radius: number;
  /** Rim width in CSS pixels. */
  band: number;
};

export type LensField = {
  /** RGBA: R/G hold the direction the backdrop is read from (128 is none), scaled so the very edge pulls 1. */
  data: Uint8ClampedArray<ArrayBuffer>;
  mapWidth: number;
  mapHeight: number;
};

/** The map is smooth, so it is drawn at most this big and stretched. */
const MAX_MAP_SIDE = 640;
/** Bigger surfaces keep the plain frost (a lens over a whole drawer costs more than it shows). */
export const MAX_LENS_AREA = 900000;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Signed distance from a point to the edge of a rounded rectangle centred on 0,0 (negative inside). */
function edgeDistance(x: number, y: number, halfWidth: number, halfHeight: number, radius: number): number {
  const qx = Math.abs(x) - (halfWidth - radius);
  const qy = Math.abs(y) - (halfHeight - radius);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

/** The lens as a displacement field (pure, so it's testable without a canvas). */
export function lensField(shape: LensShape): LensField {
  const width = Math.max(1, shape.width);
  const height = Math.max(1, shape.height);
  const scale = Math.min(1, MAX_MAP_SIDE / Math.max(width, height));
  const mapWidth = Math.max(2, Math.round(width * scale));
  const mapHeight = Math.max(2, Math.round(height * scale));
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const radius = clamp(shape.radius, 0, Math.min(halfWidth, halfHeight));
  const band = Math.max(1, shape.band);
  const step = 0.75;
  const data = new Uint8ClampedArray(mapWidth * mapHeight * 4);
  for (let row = 0; row < mapHeight; row += 1) {
    for (let column = 0; column < mapWidth; column += 1) {
      const x = (column + 0.5) / scale - halfWidth;
      const y = (row + 0.5) / scale - halfHeight;
      const depth = -edgeDistance(x, y, halfWidth, halfHeight, radius);
      let dx = 0;
      let dy = 0;
      if (depth > 0 && depth < band) {
        // A quarter-circle rim: flat on top, steepening toward the edge. Normalised so the very edge pulls 1.
        const t = 1 - depth / band;
        const pull = Math.min(t / Math.sqrt(Math.max(1 - t * t, 0.04)), 5) / 5;
        const gx = edgeDistance(x + step, y, halfWidth, halfHeight, radius) - edgeDistance(x - step, y, halfWidth, halfHeight, radius);
        const gy = edgeDistance(x, y + step, halfWidth, halfHeight, radius) - edgeDistance(x, y - step, halfWidth, halfHeight, radius);
        const length = Math.hypot(gx, gy) || 1;
        // Read from further in.
        dx = (-gx / length) * pull;
        dy = (-gy / length) * pull;
      }
      const index = (row * mapWidth + column) * 4;
      data[index] = Math.round(128 + 127 * dx);
      data[index + 1] = Math.round(128 + 127 * dy);
      data[index + 2] = 128;
      data[index + 3] = 255;
    }
  }
  return { data, mapWidth, mapHeight };
}


/** The slab's rim for a surface: min(44px, the short side / 3.5), never under 4px (--glass-lens-band caps it). */
export function slabRim(width: number, height: number, cap = 44): number {
  return Math.max(4, Math.min(cap, Math.min(width, height) / 3.5));
}

/** How far in (0..1 of the furthest) a point `depth` px inside the rim reads: 1 at the edge, 0 at the rim's end. */
export const slabPull = (depth: number, rim: number): number => (depth <= 0 || depth >= rim ? 0 : (1 - depth / rim) ** 2.6);

/** The furthest the slab reads in, in px, at the very edge. */
export const slabReach = (rim: number): number => 1.1 * rim;

/** The slab's displacement over a whole surface (pure, for tests; the filter uses `slabTiles`). */
export function slabField(shape: Omit<LensShape, 'band'> & { rim: number }): LensField {
  const width = Math.max(1, Math.round(shape.width));
  const height = Math.max(1, Math.round(shape.height));
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const radius = clamp(shape.radius, 0, Math.min(halfWidth, halfHeight));
  const step = 0.75;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const x = column + 0.5 - halfWidth;
      const y = row + 0.5 - halfHeight;
      const pull = slabPull(-edgeDistance(x, y, halfWidth, halfHeight, radius), shape.rim);
      let dx = 0;
      let dy = 0;
      if (pull > 0) {
        const gx = edgeDistance(x + step, y, halfWidth, halfHeight, radius) - edgeDistance(x - step, y, halfWidth, halfHeight, radius);
        const gy = edgeDistance(x, y + step, halfWidth, halfHeight, radius) - edgeDistance(x, y - step, halfWidth, halfHeight, radius);
        const length = Math.hypot(gx, gy) || 1;
        dx = (-gx / length) * pull;
        dy = (-gy / length) * pull;
      }
      const index = (row * width + column) * 4;
      data[index] = Math.round(128 + 127 * dx);
      data[index + 1] = Math.round(128 + 127 * dy);
      data[index + 2] = 128;
      data[index + 3] = 255;
    }
  }
  return { data, mapWidth: width, mapHeight: height };
}

/** One tile of the slab's map: where it sits on the surface (from its edges) and its picture. */
type Tile = { place: 'top-left' | 'top' | 'top-right' | 'right' | 'bottom-right' | 'bottom' | 'bottom-left' | 'left'; href: string; size: number };
type Tiles = { size: number; tiles: Tile[]; ready: Promise<void> };

/** The eight tiles for a corner radius and rim, drawn once and shared by every surface with that shape. */
const tileSets = new Map<string, Tiles>();

function crop(field: LensField, x: number, y: number, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // Only to turn the pixels into a picture, never drawn: kept in memory (willReadFrequently), as a GPU canvas
  // read back for toDataURL took ~60 ms (it stalled the first scroll when the top bar still had a lens).
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  if (!pen) throw new Error('No 2D canvas for the glass lens.');
  const piece = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row += 1) {
    const from = ((y + row) * field.mapWidth + x) * 4;
    piece.set(field.data.subarray(from, from + width * 4), row * width * 4);
  }
  pen.putImageData(new ImageData(piece, width, height), 0, 0);
  return canvas.toDataURL('image/png');
}

/** The tiles: a corner is size × size (size = the larger of the radius and the rim), an edge 1 px along it. */
export function slabTiles(radius: number, rim: number): Tiles {
  const size = Math.ceil(Math.max(radius, rim));
  const key = `${Math.round(radius)}:${Math.round(rim * 10)}`;
  let set = tileSets.get(key);
  if (set) return set;
  // A surface twice the tile and a pixel more: its corners are any surface's corners, its middle row and column
  // any surface's edges.
  const whole = size * 2 + 1;
  const field = slabField({ width: whole, height: whole, radius, rim });
  const far = whole - size;
  const tiles: Tile[] = [
    { place: 'top-left', href: crop(field, 0, 0, size, size), size },
    { place: 'top-right', href: crop(field, far, 0, size, size), size },
    { place: 'bottom-left', href: crop(field, 0, far, size, size), size },
    { place: 'bottom-right', href: crop(field, far, far, size, size), size },
    { place: 'top', href: crop(field, size, 0, 1, size), size },
    { place: 'bottom', href: crop(field, size, far, 1, size), size },
    { place: 'left', href: crop(field, 0, size, size, 1), size },
    { place: 'right', href: crop(field, far, size, size, 1), size },
  ];
  const ready = Promise.all(
    tiles.map((tile) => {
      const image = new Image();
      image.src = tile.href;
      return image.decode().catch(() => undefined);
    }),
  ).then(() => undefined);
  set = { size, tiles, ready };
  tileSets.set(key, set);
  return set;
}

/** Where each tile goes on a surface width × height (edges stretch along it). */
function tileBox(tile: Tile, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const s = Math.min(tile.size, Math.floor(width / 2), Math.floor(height / 2));
  const along = (length: number) => Math.max(0, length - 2 * s);
  switch (tile.place) {
    case 'top-left':
      return { x: 0, y: 0, width: s, height: s };
    case 'top-right':
      return { x: width - s, y: 0, width: s, height: s };
    case 'bottom-left':
      return { x: 0, y: height - s, width: s, height: s };
    case 'bottom-right':
      return { x: width - s, y: height - s, width: s, height: s };
    case 'top':
      return { x: s, y: 0, width: along(width), height: s };
    case 'bottom':
      return { x: s, y: height - s, width: along(width), height: s };
    case 'left':
      return { x: 0, y: s, width: s, height: along(height) };
    case 'right':
      return { x: width - s, y: s, width: s, height: along(height) };
  }
}

/**
 * The rim's four strips: the only places the map bends anything (its middle is flat). The filter reads, splits and
 * recombines the backdrop only inside them and lays the backdrop itself, untouched, in the middle: on the banner's
 * plate that's about a third of the pixels the three colour passes went over before, every time the art behind it
 * moved.
 */
const STRIPS = ['top', 'bottom', 'left', 'right'] as const;
type Strip = (typeof STRIPS)[number];
const STRIP_TILES: Record<Strip, Tile['place'][]> = {
  top: ['top-left', 'top', 'top-right'],
  bottom: ['bottom-left', 'bottom', 'bottom-right'],
  left: ['left'],
  right: ['right'],
};

/** Where a strip sits on a surface width × height (the tiles' boxes, joined). */
export function stripBox(strip: Strip, size: number, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const s = Math.min(size, Math.floor(width / 2), Math.floor(height / 2));
  const along = Math.max(0, height - 2 * s);
  switch (strip) {
    case 'top':
      return { x: 0, y: 0, width, height: s };
    case 'bottom':
      return { x: 0, y: height - s, width, height: s };
    case 'left':
      return { x: 0, y: s, width: s, height: along };
    case 'right':
      return { x: width - s, y: s, width: s, height: along };
  }
}

type Slab = { svg: SVGSVGElement; filter: SVGFilterElement; images: SVGFEImageElement[]; strips: Record<Strip, SVGElement[]>; out: SVGFEMergeElement; joins: Record<Strip, SVGFEMergeNodeElement>; tiles: Tiles; key: string; size: string };
const slabs = new Map<Element, Slab>();

/** Slab surfaces' split: red reads this much further than green, blue this much less. */
const SPLIT = 0.15;

function buildSlab(id: string, tiles: Tiles, reach: number, split: number): Omit<Slab, 'key' | 'size'> {
  const holder = svg('svg', { width: 0, height: 0, 'aria-hidden': 'true', focusable: 'false', style: 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none' });
  const filter = svg('filter', { id, x: 0, y: 0, width: 1, height: 1, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
  const images = tiles.tiles.map((tile, index) => svg('feImage', { href: tile.href, preserveAspectRatio: 'none', result: `tile-${index}` }));
  filter.append(...images);
  // feDisplacementMap moves by scale × (value − 0.5): twice the furthest reach makes the edge's 255 read `reach` px in.
  const scales = { red: 2 * reach * (1 + split), green: 2 * reach, blue: 2 * reach * (1 - split) };
  const strips = {} as Record<Strip, SVGElement[]>;
  for (const strip of STRIPS) {
    const nodes: SVGElement[] = [];
    // The strip's own map: its tiles, nothing else.
    const map = svg('feMerge', { result: `map-${strip}` });
    for (const place of STRIP_TILES[strip]) {
      const index = tiles.tiles.findIndex((tile) => tile.place === place);
      map.append(svg('feMergeNode', { in: `tile-${index}` }));
    }
    nodes.push(map);
    for (const colour of ['red', 'green', 'blue'] as const) {
      nodes.push(
        svg('feDisplacementMap', { in: 'SourceGraphic', in2: `map-${strip}`, scale: Math.round(scales[colour] * 100) / 100, xChannelSelector: 'R', yChannelSelector: 'G', result: `${strip}-${colour}-scene` }),
        svg('feColorMatrix', { in: `${strip}-${colour}-scene`, type: 'matrix', values: ONLY[colour], result: `${strip}-${colour}` }),
      );
    }
    // Each pass holds one channel, so screening them adds them back into one picture.
    nodes.push(
      svg('feBlend', { in: `${strip}-red`, in2: `${strip}-green`, mode: 'screen', result: `${strip}-red-green` }),
      svg('feBlend', { in: `${strip}-red-green`, in2: `${strip}-blue`, mode: 'screen', result: `${strip}-bent` }),
    );
    filter.append(...nodes);
    strips[strip] = nodes;
  }
  // The middle bends nothing: the backdrop as it is, with the four bent strips over it.
  const out = svg('feMerge', {});
  const joins = Object.fromEntries(STRIPS.map((strip) => [strip, svg('feMergeNode', { in: `${strip}-bent` })])) as Record<Strip, SVGFEMergeNodeElement>;
  out.append(svg('feMergeNode', { in: 'SourceGraphic' }), ...STRIPS.map((strip) => joins[strip]));
  filter.append(out);
  holder.append(filter);
  document.body.append(holder);
  return { svg: holder, filter, images, strips, out, joins, tiles };
}

/** Moves a slab's tiles and strips to a surface's size (a resize changes no picture). */
function placeSlab(slab: Slab, width: number, height: number): void {
  slab.filter.setAttribute('width', String(width));
  slab.filter.setAttribute('height', String(height));
  slab.tiles.tiles.forEach((tile, index) => {
    const box = tileBox(tile, width, height);
    const image = slab.images[index]!;
    for (const [name, value] of Object.entries(box)) image.setAttribute(name, String(value));
  });
  for (const strip of STRIPS) {
    const box = stripBox(strip, slab.tiles.size, width, height);
    for (const node of slab.strips[strip]) for (const [name, value] of Object.entries(box)) node.setAttribute(name, String(value));
    // A surface no taller than its two corners (a pill, a round button) has no side strips: an empty one stays out of
    // the result rather than leaning on how an empty filter region is drawn.
    const join = slab.joins[strip];
    const empty = box.width <= 0 || box.height <= 0;
    if (empty && join.isConnected) join.remove();
    else if (!empty && !join.isConnected) slab.out.append(join);
  }
}

function releaseSlab(element: Element): void {
  const slab = slabs.get(element);
  if (!slab) return;
  slab.svg.remove();
  slabs.delete(element);
  if (element instanceof HTMLElement) {
    element.style.removeProperty('--glass-lens');
    delete element.dataset.glassLens;
  }
}

/** Surfaces under this on their short side keep the material without the lens. */
export const MIN_SLAB_SIDE = 32;

function fitSlab(element: HTMLElement, own: Styles, width: number, height: number, depth: number): void {
  // On its own compositing layer (will-change, an animation) Chrome can draw the map instead of the bent backdrop.
  if (Math.min(width, height) < MIN_SLAB_SIDE || own.willChange !== 'auto' || own.animationName !== 'none') return releaseSlab(element);
  const radiusPx = radius(own.borderTopLeftRadius, width, height);
  const rim = slabRim(width, height, number(own, '--glass-lens-band', 44));
  const split = Math.max(0, number(own, '--glass-lens-split', SPLIT));
  const reach = slabReach(rim) * depth;
  const key = [Math.round(radiusPx), Math.round(rim * 10), Math.round(reach * 10), split].join(':');
  const size = `${width}x${height}`;
  const had = slabs.get(element);
  if (had?.key === key) {
    if (had.size !== size) {
      placeSlab(had, width, height);
      had.size = size;
    }
    return;
  }
  releaseSlab(element);
  let built: Slab;
  try {
    const id = `glass-slab-${++serial}`;
    built = { ...buildSlab(id, slabTiles(radiusPx, rim), reach, split), key, size };
  } catch {
    return;
  }
  placeSlab(built, width, height);
  slabs.set(element, built);
  // Pointed at only once its tiles have decoded.
  void built.tiles.ready.then(() => {
    if (slabs.get(element) !== built) return;
    element.style.setProperty('--glass-lens', `url(#${built.filter.id})`);
    element.dataset.glassLens = 'on';
  });
}

type Look = { bend: number; split: number; blur: number; saturation: number };
type Lens = { id: string; node: SVGFilterElement; users: number };

const SVG = 'http://www.w3.org/2000/svg';
const lenses = new Map<string, Lens>();
const used = new Map<Element, string>();
let holder: SVGSVGElement | null = null;
let serial = 0;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  return node;
}

/** Keep one colour of the bent backdrop. */
const ONLY = {
  red: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
  green: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
  blue: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
} as const;

function buildFilter(id: string, field: LensField, width: number, height: number, look: Look): SVGFilterElement {
  const canvas = document.createElement('canvas');
  canvas.width = field.mapWidth;
  canvas.height = field.mapHeight;
  // Kept in memory, as in `crop`: it's only read back as a PNG.
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  if (!pen) throw new Error('No 2D canvas for the glass lens.');
  pen.putImageData(new ImageData(field.data, field.mapWidth, field.mapHeight), 0, 0);
  const filter = svg('filter', {
    id,
    x: 0,
    y: 0,
    width,
    height,
    filterUnits: 'userSpaceOnUse',
    primitiveUnits: 'userSpaceOnUse',
    'color-interpolation-filters': 'sRGB',
  });
  filter.append(
    svg('feImage', { href: canvas.toDataURL('image/png'), x: 0, y: 0, width, height, preserveAspectRatio: 'none', result: 'map' }),
    svg('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: look.blur, edgeMode: 'duplicate', result: 'soft' }),
  );
  (['red', 'green', 'blue'] as const).forEach((colour, index) => {
    filter.append(
      svg('feDisplacementMap', {
        in: 'soft',
        in2: 'map',
        scale: Math.round(look.bend * (1 + look.split * index) * 100) / 100,
        xChannelSelector: 'R',
        yChannelSelector: 'G',
        result: `${colour}-scene`,
      }),
      svg('feColorMatrix', { in: `${colour}-scene`, type: 'matrix', values: ONLY[colour], result: colour }),
    );
  });
  filter.append(
    svg('feComposite', { in: 'red', in2: 'green', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'red-green' }),
    svg('feComposite', { in: 'red-green', in2: 'blue', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'rgb' }),
    svg('feColorMatrix', { in: 'rgb', type: 'saturate', values: look.saturation }),
  );
  return filter;
}

function number(style: Styles, name: string, fallback: number): number {
  const value = Number.parseFloat(style.getPropertyValue(name));
  return Number.isFinite(value) ? value : fallback;
}

function radius(value: string, width: number, height: number): number {
  const most = Math.min(width, height) / 2;
  const first = value.trim().split(/\s+/)[0] ?? '0';
  const parsed = Number.parseFloat(first);
  if (!Number.isFinite(parsed)) return 0;
  return clamp(first.endsWith('%') ? (parsed / 100) * Math.min(width, height) : parsed, 0, most);
}

function release(element: Element): void {
  const key = used.get(element);
  if (key === undefined) return;
  used.delete(element);
  if (element instanceof HTMLElement) {
    element.style.removeProperty('--glass-lens');
    delete element.dataset.glassLens;
  }
  const lens = lenses.get(key);
  if (lens && --lens.users <= 0) {
    lens.node.remove();
    lenses.delete(key);
  }
}

/** Measures one surface and gives it its lens, or takes it away where its depth is 0. */
/** The computed values a lens is fitted from, copied out so fitting several surfaces reads the page once. */
type Styles = { getPropertyValue(name: string): string; borderTopLeftRadius: string; willChange: string; animationName: string };
const READ = ['--glass-lens-depth', '--glass-lens-profile', '--glass-lens-band', '--glass-lens-bend', '--glass-lens-split', '--glass-lens-blur', '--glass-lens-saturation'];
function copied(style: CSSStyleDeclaration): Styles {
  const values = new Map(READ.map((name) => [name, style.getPropertyValue(name)]));
  return { getPropertyValue: (name) => values.get(name) ?? '', borderTopLeftRadius: style.borderTopLeftRadius, willChange: style.willChange, animationName: style.animationName };
}
type Reading = { own: Styles; width: number; height: number };
/** Everything `fit` needs from the page, read before anything is written. */
function read(element: HTMLElement): Reading {
  return { own: copied(getComputedStyle(element)), width: Math.round(element.clientWidth), height: Math.round(element.clientHeight) };
}

function fit(element: HTMLElement, { own, width, height }: Reading): void {
  const depth = number(own, '--glass-lens-depth', 0);
  if (depth <= 0 || width < 8 || height < 8 || width * height > MAX_LENS_AREA) {
    releaseSlab(element);
    return release(element);
  }
  if (own.getPropertyValue('--glass-lens-profile').trim() === 'slab') {
    release(element);
    return fitSlab(element, own, width, height, depth);
  }
  releaseSlab(element);

  const shape: LensShape = {
    width,
    height,
    radius: radius(own.borderTopLeftRadius, width, height),
    band: clamp(number(own, '--glass-lens-band', 14), 4, height / 2),
  };
  const look: Look = {
    bend: number(own, '--glass-lens-bend', 28) * depth,
    split: Math.max(0, number(own, '--glass-lens-split', 0.08)),
    blur: Math.max(0, number(own, '--glass-lens-blur', 0.6)),
    saturation: number(own, '--glass-lens-saturation', 1.4),
  };
  const key = [width, height, Math.round(shape.radius), shape.band, look.bend, look.split, look.blur, look.saturation].join(':');
  if (used.get(element) === key) return;
  release(element);

  let lens = lenses.get(key);
  if (!lens) {
    if (!holder) {
      holder = svg('svg', { width: 0, height: 0, 'aria-hidden': 'true', focusable: 'false', style: 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none' });
      document.body.append(holder);
    }
    const id = `glass-lens-${++serial}`;
    try {
      lens = { id, node: buildFilter(id, lensField(shape), width, height, look), users: 0 };
    } catch {
      return;
    }
    holder.append(lens.node);
    lenses.set(key, lens);
  }
  lens.users += 1;
  used.set(element, key);
  element.style.setProperty('--glass-lens', `url(#${lens.id})`);
  element.dataset.glassLens = 'on';
}

/** Only Chromium takes an SVG filter in backdrop-filter (WebKit and Gecko drop the whole declaration). */
export function lensSupported(userAgent = navigator.userAgent): boolean {
  return /Chrom(e|ium)\//.test(userAgent) && !/\bAndroid\b/.test(userAgent);
}


/**
 * Keeps every surface on screen that may carry the lens fitted to it: as they appear, change size, or the Look,
 * theme or effects change. Nothing runs while nothing changes.
 */
export function startGlassLenses(): void {
  if (!lensSupported() || typeof ResizeObserver !== 'function' || typeof MutationObserver !== 'function') return;
  const root = document.documentElement;
  const watched = new Set<HTMLElement>();
  const dirty = new Set<HTMLElement>();
  let frame = 0;
  let sweep = false;
  /** The Look, theme or effects changed: every surface is fitted again, not only new ones. */
  let refitAll = false;

  /** Elements added to the page since the last sweep: only their subtrees are searched for new surfaces. */
  const added = new Set<Element>();

  const flush = () => {
    frame = 0;
    if (sweep) {
      sweep = false;
      const all = refitAll;
      refitAll = false;
      // Only the Glass Look's colours have lenses (the top bar, whatever the theme, has none).
      const on = root.dataset.themeStyle === 'glass';
      for (const element of watched) {
        if (!element.isConnected || !on) {
          resizes.unobserve(element);
          watched.delete(element);
          release(element);
          releaseSlab(element);
        } else if (all) {
          // A page's cards coming and going (a row loading, a hover card) leave the surfaces already fitted as they
          // are; their own sizes are watched. Refitting all of them on every change made scrolling Discover stutter.
          dirty.add(element);
        }
      }
      if (on) {
        // The whole page only when the Look or theme changed (or at the start). Otherwise only what was added: a
        // search of the whole page on every change cost a few ms each frame while Discover added its cards a few
        // per frame (about 100 ms of each page of cards in the cloud).
        const found: Iterable<HTMLElement> = all
          ? document.querySelectorAll<HTMLElement>(LENS_SURFACES)
          : [...added].flatMap((element) =>
              element.isConnected ? [...(element.matches(LENS_SURFACES) ? [element as HTMLElement] : []), ...element.querySelectorAll<HTMLElement>(LENS_SURFACES)] : [],
            );
        for (const element of found) {
          if (watched.has(element)) continue;
          watched.add(element);
          resizes.observe(element);
          dirty.add(element);
        }
      }
      added.clear();
    }
    // Every surface read first, then all fitted: reading one after fitting another made the browser restyle the
    // whole page each time (a second and more in Glass opening a title page, with dozens of glass buttons).
    const readings = [...dirty].filter((element) => element.isConnected).map((element) => [element, read(element)] as const);
    for (const [element, reading] of readings) fit(element, reading);
    dirty.clear();
  };
  const schedule = () => {
    frame ||= requestAnimationFrame(flush);
  };
  const resizes = new ResizeObserver((entries) => {
    for (const entry of entries) if (entry.target instanceof HTMLElement) dirty.add(entry.target);
    schedule();
  });
  const changes = new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) if (node instanceof Element) added.add(node);
    sweep = true;
    schedule();
  });
  changes.observe(document.body, { childList: true, subtree: true });
  const looks = new MutationObserver(() => {
    sweep = refitAll = true;
    schedule();
  });
  // A slab surface that was sliding or fading in (its own layer) gets its lens once it settles.
  for (const type of ['transitionend', 'animationend'] as const) {
    document.addEventListener(type, (event) => {
      if (event.target instanceof HTMLElement && watched.has(event.target)) {
        dirty.add(event.target);
        schedule();
      }
    });
  }
  // The Look, theme and effects (and the theme's colours, in style) all live on the root.
  looks.observe(root, { attributes: true, attributeFilter: ['data-theme-style', 'data-theme', 'data-effects', 'data-nav', 'data-nav-place', 'class', 'style', 'data-tint', 'data-platform'] });
  sweep = refitAll = true;
  schedule();
}
