/**
 * The app fixture's artwork (app-fixture.ts): every request for another host is answered here,
 * so the page never reaches the network. Posters, backgrounds and logos are drawn as SVG from
 * their address (a colour from the address, the title from its file name); anything else is a 404.
 * Served by Vite as a module worker, scoped to /tests/ui/.
 */
interface FetchEvent extends Event {
  request: Request;
  respondWith(response: Response | Promise<Response>): void;
}
interface Scope {
  addEventListener(type: 'install' | 'activate', listener: (event: Event & { waitUntil(p: Promise<unknown>): void }) => void): void;
  addEventListener(type: 'fetch', listener: (event: FetchEvent) => void): void;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  location: Location;
}
const scope = self as unknown as Scope;
export {};

scope.addEventListener('install', () => void scope.skipWaiting());
scope.addEventListener('activate', (event) => event.waitUntil(scope.clients.claim()));

const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
const escapeXml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const LOGO_FONT = 110;
const LOGO_LINE = 120;
const logoLines = (title: string): string[] => {
  const words = title.split(' ');
  return words.length >= 3 ? words : [title];
};
/** About as wide and tall as the logo's text (Georgia's letters average about half their size). */
function logoSize(title: string): [number, number] {
  const lines = logoLines(title);
  return [Math.ceil(Math.max(...lines.map((l) => l.length)) * LOGO_FONT * 0.5) + 8, LOGO_LINE * lines.length];
}

const KINDS = /\/(poster|background|logo|still|thumb|avatar|channel|face|provider)[/-]/;

/** Title-cased words from a file name: `the-last-harbor.svg` or `poster-the-last-harbor.jpg` → `The Last Harbor`. */
function words(path: string): string {
  const file = decodeURIComponent(path.split('/').pop() ?? '')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/^(poster|background|logo|still|thumb|avatar|channel|face|provider)-/, '');
  return file.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Rolling hills from `seed`: a path across the picture at about `y` (0–1 of its height). */
function hills(seed: number, w: number, h: number, y: number, rough: number): string {
  const steps = 6;
  let d = `M0 ${h}`;
  for (let i = 0; i <= steps; i++) d += ` L${(w * i) / steps} ${h * (y - (((seed >> (i * 3)) & 7) / 7) * rough)}`;
  return `${d} L${w} ${h} Z`;
}

const artKind = (url: URL): string => KINDS.exec(url.pathname)?.[1] ?? (/\/w(?:780|1280)|original/.test(url.pathname) ? 'background' : 'poster');

function art(url: URL): string {
  const kind = artKind(url);
  const seed = hash(url.pathname.replace(KINDS, '/'));
  const hue = seed % 360;
  const title = url.searchParams.get('t') ?? words(url.pathname);
  const name = escapeXml(title);
  const [w, h] = kind === 'poster' ? [400, 600] : kind === 'logo' ? logoSize(title) : kind === 'avatar' || kind === 'channel' || kind === 'face' || kind === 'provider' ? [300, 300] : [1280, 720];
  const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
  if (kind === 'logo') {
    // Cropped tight, as TMDB's are: one wide line, or a stacked block for names of three words or more.
    const lines = logoLines(title);
    // Squeezed to the width logoSize gave it (its fonts vary by machine), so a logo never reads as cut off by the page.
    const text = lines.map((line, i) => `<tspan x="50%" y="${LOGO_LINE * (i + 0.8)}" textLength="${Math.ceil(line.length * LOGO_FONT * 0.5)}" lengthAdjust="spacingAndGlyphs">${escapeXml(line)}</tspan>`).join('');
    return svg(`<text text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="${LOGO_FONT}" fill="#fff" stroke="hsl(${hue} 60% 20%)" stroke-width="3" paint-order="stroke">${text}</text>`);
  }
  const sky = `<defs><linearGradient id="g" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="hsl(${hue} 55% 46%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360} 60% 12%)"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>`;
  if (kind === 'face' || kind === 'avatar') {
    // Head and shoulders.
    return svg(`${sky}<circle cx="150" cy="120" r="58" fill="hsl(${(hue + 20) % 360} 30% 78%)"/><path d="M40 300 C40 210 100 190 150 190 C200 190 260 210 260 300 Z" fill="hsl(${(hue + 200) % 360} 35% 30%)"/>`);
  }
  if (kind === 'channel' || kind === 'provider') {
    return svg(`${sky}<text x="50%" y="62%" text-anchor="middle" font-family="Arial, sans-serif" font-weight="800" font-size="120" fill="#fff">${escapeXml(title.slice(0, 2))}</text>`);
  }
  // A landscape: a sun or moon, a far range, a near range and a figure, so stills and backdrops read as scenes.
  const sun = `<circle cx="${0.2 * w + (seed % 60) / 100 * w}" cy="${h * (0.22 + ((seed >> 4) % 20) / 100)}" r="${Math.min(w, h) * 0.12}" fill="hsl(${(hue + 30) % 360} 90% 80% / .85)"/>`;
  const far = `<path d="${hills(seed, w, h, 0.62, 0.22)}" fill="hsl(${(hue + 200) % 360} 30% 28% / .8)"/>`;
  const near = `<path d="${hills(seed >> 5, w, h, 0.8, 0.14)}" fill="hsl(${hue} 35% 9%)"/>`;
  const fx = 0.55 * w + ((seed >> 7) % 30) / 100 * w;
  const figure = kind === 'poster' ? '' : `<g fill="hsl(${hue} 35% 6%)"><circle cx="${fx}" cy="${h * 0.6}" r="${h * 0.035}"/><rect x="${fx - h * 0.03}" y="${h * 0.63}" width="${h * 0.06}" height="${h * 0.16}" rx="${h * 0.02}"/></g>`;
  const label = kind === 'poster' ? `<text x="50%" y="88%" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="${Math.max(24, Math.min(44, 620 / Math.max(name.length, 1)))}" fill="#fff">${name}</text>` : '';
  return svg(sky + sun + far + near + figure + label);
}

/** Pages that asked for no artwork (`no-art` / `offline`): every picture fails, as with no network or a dead CDN. */
const noArt = new Set<string>();
/** Pages that asked for slow backdrops (`slow-art=<ms>`): each banner-sized picture arrives that long after it's asked for, as on slow Wi-Fi. */
const slowArt = new Map<string, number>();
/** Pages that asked for slow card pictures (`slow-cards=<ms>`): every other picture (posters, logos, stills) arrives that long after it's asked for. */
const slowCards = new Map<string, number>();
/** Pages that asked for flaky art (`flaky-art`): each picture's first download fails, as when an art host drops
 *  its connection mid-scroll; asked for again, it comes. */
const flakyArt = new Map<string, Set<string>>();
(self as unknown as { addEventListener(type: 'message', listener: (event: MessageEvent) => void): void }).addEventListener('message', (event) => {
  const id = (event.source as { id?: string } | null)?.id;
  const data = event.data as { noArt?: boolean; slowArt?: number; slowCards?: number; flakyArt?: boolean } | null;
  const wanted = data?.noArt;
  if (id && wanted) noArt.add(id);
  else if (id && wanted === false) noArt.delete(id);
  if (id && typeof data?.slowArt === 'number') slowArt.set(id, data.slowArt);
  if (id && typeof data?.slowCards === 'number') slowCards.set(id, data.slowCards);
  if (id && data?.flakyArt) flakyArt.set(id, new Set());
  event.ports[0]?.postMessage(true);
});

scope.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin === scope.location.origin) return;
  // A person's own badge pack, fetched for real only with `real-art` (app-fixture.ts art_fetch).
  if (url.origin === 'https://raw.githubusercontent.com') return;
  // The art server for perf runs (`perf-art`, tests/perf/art-server.mjs): the real network, untouched.
  if (url.hostname === 'perfnet.orbit.test') return;
  const headers = { 'access-control-allow-origin': '*', 'cache-control': 'max-age=3600' };
  if (noArt.has((event as unknown as { clientId: string }).clientId)) {
    event.respondWith(Response.error());
    return;
  }
  const failedOnce = flakyArt.get((event as unknown as { clientId: string }).clientId);
  if (failedOnce && !failedOnce.has(url.href)) {
    failedOnce.add(url.href);
    event.respondWith(Response.error());
    return;
  }
  // `perf-catalog` artwork: real JPEGs about the size and weight of Cinemeta's posters and TMDB's backdrops, so
  // decoding costs what it does with real art (an SVG is drawn, not decoded).
  if (url.hostname === 'perfart.orbit.test') {
    // `slow-art` holds these backdrops back too, and `slow-cards` their posters and logos.
    const client = (event as unknown as { clientId: string }).clientId;
    const delay = (url.pathname.startsWith('/background/') ? slowArt : slowCards).get(client) ?? 0;
    const answer = () => perfJpeg(url).then((blob) => new Response(blob, { headers: { ...headers, 'content-type': blob.type } }));
    event.respondWith(delay ? new Promise<void>((resolve) => setTimeout(resolve, delay)).then(answer) : answer());
    return;
  }
  if (event.request.destination === 'image' || /\.(jpe?g|png|webp|svg|gif)$/i.test(url.pathname)) {
    const body = art(url);
    const client = (event as unknown as { clientId: string }).clientId;
    const delay = (artKind(url) === 'background' ? slowArt : slowCards).get(client) ?? 0;
    const answer = () => new Response(body, { headers: { ...headers, 'content-type': 'image/svg+xml' } });
    event.respondWith(delay ? new Promise((resolve) => setTimeout(() => resolve(answer()), delay)) : answer());
  } else {
    event.respondWith(new Response('', { status: 404, headers }));
  }
});

/** Made once per variant and shared by many addresses: each address is still its own picture to the page, so
 *  each is fetched and decoded separately, while the worker doesn't spend the page's CPU drawing new ones. */
const perfPool = new Map<string, Promise<Blob>>();
function perfJpeg(url: URL): Promise<Blob> {
  const poster = url.pathname.startsWith('/poster/');
  const logo = url.pathname.startsWith('/logo/');
  const key = `${logo ? 'l' : poster ? 'p' : 'b'}${hash(url.pathname) % 24}`;
  let blob = perfPool.get(key);
  if (!blob) perfPool.set(key, (blob = logo ? drawPerfLogo(hash(key)) : drawPerfJpeg(poster, hash(key))));
  return blob;
}

/** A title logo as TMDB sends one: an 800x240 PNG, cut out (transparent), light or dark lettering. */
async function drawPerfLogo(seed: number): Promise<Blob> {
  const canvas = new OffscreenCanvas(800, 240);
  const ctx = canvas.getContext('2d')!;
  ctx.font = 'bold 150px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 8;
  ctx.strokeStyle = `hsl(${seed % 360} 60% 20%)`;
  ctx.fillStyle = seed % 5 === 0 ? `hsl(${seed % 360} 40% 18%)` : '#f4f1ea';
  const word = ['ORBIT', 'HARBOR', 'NORTH', 'EMBER', 'SIGNAL', 'DRIFT'][seed % 6]!;
  ctx.strokeText(word, 400, 125, 780);
  ctx.fillText(word, 400, 125, 780);
  return canvas.convertToBlob({ type: 'image/png' });
}

/** A noisy JPEG (so it weighs what a photo does): 500x750 for a poster, 1280x720 for a backdrop. */
async function drawPerfJpeg(poster: boolean, seed: number): Promise<Blob> {
  const [w, h] = poster ? [500, 750] : [1280, 720];
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, w * 0.4, h);
  grad.addColorStop(0, `hsl(${seed % 360} 55% 46%)`);
  grad.addColorStop(1, `hsl(${(seed + 40) % 360} 60% 12%)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // Grain and shapes: detail a JPEG can't squeeze away, like a real photo's.
  const noise = ctx.getImageData(0, 0, w, h);
  let r = seed || 1;
  for (let i = 0; i < noise.data.length; i += 4) {
    r = (Math.imul(r, 1103515245) + 12345) >>> 0;
    const d = ((r >>> 24) & 63) - 32;
    noise.data[i] = noise.data[i]! + d;
    noise.data[i + 1] = noise.data[i + 1]! + d;
    noise.data[i + 2] = noise.data[i + 2]! + d;
  }
  ctx.putImageData(noise, 0, 0);
  for (let i = 0; i < 12; i++) {
    r = (Math.imul(r, 1103515245) + 12345) >>> 0;
    ctx.fillStyle = `hsl(${(seed + i * 29) % 360} 50% ${20 + (r % 50)}% / .5)`;
    ctx.beginPath();
    ctx.arc((r % w), ((r >>> 8) % h), 20 + ((r >>> 16) % 120), 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}
