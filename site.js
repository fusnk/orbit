// Artwork for the mock is drawn here, so the page needs no images.
function art(w, h, seed, palette) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    const s = Math.sin(5.2 * u + 3.1 * Math.sin(3.4 * v + 1.3 + seed) + 1.6 * Math.sin(6 * u * v + 0.5));
    const t = Math.sin(4.6 * v - 2.2 * Math.cos(4.2 * u + seed) + s * 1.7);
    const k = Math.max(0, Math.min(0.9999, (s * 0.5 + 0.5) * 0.65 + (t * 0.5 + 0.5) * 0.35)) * (palette.length - 1);
    const i0 = Math.floor(k), f = k - i0, a = palette[i0], b = palette[i0 + 1];
    const shade = 0.86 + 0.14 * Math.sin(s * 3.1 + t * 2.3);
    const hi = Math.pow(Math.max(0, Math.cos((s * 2.4 + t * 1.1) * 2.6)), 10) * 0.5;
    const o = (y * w + x) * 4;
    for (let ch = 0; ch < 3; ch++) d[o + ch] = Math.min(255, (a[ch] + (b[ch] - a[ch]) * f) * shade + hi * 255);
    d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL('image/jpeg', 0.88);
}

const PEARL = [[196, 178, 255], [168, 228, 255], [255, 188, 214], [246, 214, 160], [186, 244, 218], [196, 178, 255]];
document.getElementById('art').style.backgroundImage = `url(${art(640, 400, 0.4, PEARL)})`;

const ROW = [
  ['Night Drive', [[20, 24, 60], [80, 40, 140], [240, 90, 120], [20, 24, 60]], 0.62],
  ['Golden Hour', [[120, 50, 20], [240, 160, 70], [255, 220, 150], [120, 50, 20]], 0.85],
  ['Paper Moons', [[30, 40, 50], [90, 130, 150], [220, 230, 230], [30, 40, 50]], 0.48],
  ['Salt & Static', [[10, 60, 60], [40, 160, 140], [200, 240, 210], [10, 60, 60]], 0.2],
  ['The Long Room', [[60, 10, 20], [170, 40, 60], [250, 170, 150], [60, 10, 20]], 0.7],
  ['Low Tide', [[16, 30, 54], [60, 110, 170], [200, 220, 240], [16, 30, 54]], 0.35],
];
const row = document.getElementById('row'), thumbs = document.getElementById('thumbs');
ROW.forEach(([name, pal, p], i) => {
  const pic = art(192, 108, 1.3 + i * 1.7, pal);
  const t = document.createElement('div'); t.className = 'tile';
  t.style.backgroundImage = `url(${pic})`;
  const s = document.createElement('span'); s.textContent = name;
  const bar = document.createElement('div'); bar.className = 'bar';
  const u = document.createElement('u'); u.style.width = p * 100 + '%'; bar.appendChild(u);
  t.append(s, bar); row.appendChild(t);
  if (i < 4) { const th = document.createElement('i'); th.style.backgroundImage = `url(${pic})`; thumbs.appendChild(th); }
});
const first = document.createElement('i'); first.style.backgroundImage = document.getElementById('art').style.backgroundImage; thumbs.prepend(first);
document.getElementById('peekL').style.backgroundImage = `url(${art(160, 320, 2.2, ROW[4][1])})`;
document.getElementById('peekR').style.backgroundImage = `url(${art(160, 320, 4.1, ROW[1][1])})`;

// The menu, drawn once; each Look reshapes the bar around it.
const ICONS = {
  Home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', Movies: 'M4 5h16v14H4zM8 5v14M16 5v14', 'TV Shows': 'M3 8h18v12H3zM8 3l4 4 4-4',
  Discover: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM15.5 8.5l-2 5-5 2 2-5z',
  'My Library': 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
};
const nav = document.getElementById('nav');
Object.entries(ICONS).forEach(([label, d], i) => {
  const s = document.createElement('span'); if (i === 0) s.className = 'on';
  s.innerHTML = `<svg viewBox="0 0 24 24"><path d="${d}"/></svg><em>${label}</em>`;
  nav.appendChild(s);
});

// The five Looks as the app defines them (src/theme/looks.ts and each theme's colours): the bar, the banner, corners and type.
// New installs start on Orbit Arc. Every Look uses the Stage player.
const CORNERS = { classic: ['1.2cqi', '0.8cqi', '2cqi'], sharp: ['0.35cqi', '0.25cqi', '0.35cqi'], round: ['2cqi', '1.4cqi', '2cqi'] };
const LOOKS = {
  'Orbit Arc': { bg: '#0b0a09', panel: '#161412', text: '#f4f2ef', mut: '#b5aea7', acc: '#e5484d', corners: 'classic', nav: 'pill', hero: 'frame', ind: 'dash', tag: 'text',
    note: 'The default. One pill holds the logo, the menu and the window buttons; the banner sits in a frame with the words at its top.' },
  'Crimson': { bg: '#000000', panel: '#141414', text: '#ffffff', mut: '#b3b3b3', acc: '#e3101e', corners: 'sharp', nav: 'start', hero: 'cine', ind: 'dots', overlap: true, dotw: true,
    font: "'Segoe UI', Helvetica, Arial, sans-serif", head: "'Segoe UI', Helvetica, Arial, sans-serif",
    note: 'True black and red. No bar at all: the menu follows the logo over a full-bleed banner that the rows rise into. Sharp corners.' },
  'Premiere': { bg: '#0a0f1f', panel: '#121a30', text: '#eef2ff', mut: '#a9b3cf', acc: '#5b8cff', corners: 'round', nav: 'wide', tabs: 'icons', search: 'field', mark: 'caps', hero: 'carousel', ind: 'dots', tag: 'acc',
    font: "'Plus Jakarta Sans', var(--body)", head: "'Plus Jakarta Sans', var(--body)",
    note: 'A polished streaming service in deep blue: a wide bar with a search box, the Carousel banner with the next titles peeking in, soft round cards.' },
  'Glass': { on: '#1b1208', bg: '#100c13', panel: '#1c1621', text: '#fcf8f2', mut: '#e6dfd6', acc: '#ffa443', corners: 'round', nav: 'pill', hero: 'card', ind: 'thumbs', amb: true,
    font: "'IBM Plex Sans', 'Segoe UI', system-ui, sans-serif", head: "'IBM Plex Sans', 'Segoe UI', system-ui, sans-serif", hw: 600,
    note: 'Citrus light behind frosted glass: a floating pill, the words on a glass card over the art, small round posters, Plex type.' },
  'Afterglow': { on: '#1b1208', bg: '#0b0a09', panel: '#171411', text: '#f4f0e8', mut: '#c1b8ac', acc: '#ff9157', corners: 'classic', nav: 'wide', tabs: 'fill', hero: 'cine', ind: 'dots', play: 'acc', dotw: true,
    head: "'Fraunces', Georgia, 'Times New Roman', serif", hw: 600, btn: '0.5cqi',
    note: 'Calm by design: no glow, so the copper stays on Play, the current page and progress. Serif titles, like a magazine.' },
};
const app = document.getElementById('app');
const looks = document.querySelector('.looks');
const lookNote = document.getElementById('lookNote');
function apply(name) {
  const L = LOOKS[name], [r, tr, cr] = CORNERS[L.corners];
  const vars = { bg: L.bg, panel: L.panel, text: L.text, mut: L.mut, acc: L.acc, r, tr, cr, br: L.btn || '3cqi', s: L.scale || 1, hw: L.hw || 800,
    on: L.on || '#fff', f: L.font || 'var(--body)', h: L.head || 'var(--display)' };
  Object.entries(vars).forEach(([k, v]) => app.style.setProperty(`--a-${k}`, v));
  Object.assign(app.dataset, { nav: L.nav, hero: L.hero, ind: L.ind, play: L.play || '', tabs: L.tabs || '', search: L.search || '', mark: L.mark || '', tag: L.tag || '' });
  app.toggleAttribute('data-overlap', !!L.overlap); app.toggleAttribute('data-amb', !!L.amb); app.toggleAttribute('data-dotw', !!L.dotw);
  app.setAttribute('aria-label', `Orbit's Home screen in the ${name} Look`);
  app.classList.remove('swap'); void app.offsetWidth; app.classList.add('swap');
  lookNote.innerHTML = `<b>${name}.</b> ${L.note}`;
  looks.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.look === name)));
  placeSel();
}
// The cream lozenge slides under the chosen Look.
function placeSel() {
  const on = looks.querySelector('button[aria-pressed="true"]'), sel = looks.querySelector('.sel');
  if (!on || !sel) return;
  sel.style.setProperty('--sel-x', on.offsetLeft + 'px');
  sel.style.setProperty('--sel-w', on.offsetWidth + 'px');
}
// On a phone the dial scrolls: keep the chosen Look in view and drop the edge fade at the end.
looks.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const left = b.offsetLeft - (looks.clientWidth - b.offsetWidth) / 2;
  looks.scrollTo({ left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});
looks.addEventListener('scroll', () => looks.classList.toggle('at-end', looks.scrollLeft + looks.clientWidth >= looks.scrollWidth - 4), { passive: true });
addEventListener('resize', placeSel);
document.fonts?.ready.then(placeSel);
Object.keys(LOOKS).forEach((name) => {
  const b = document.createElement('button'); b.type = 'button'; b.dataset.look = name;
  const dot = document.createElement('i'); dot.style.background = LOOKS[name].acc;
  b.append(dot, name); b.addEventListener('click', () => apply(name)); looks.appendChild(b);
});
apply('Orbit Arc');
app.classList.remove('swap');

// The paste box only shows the review step; nothing is fetched.
document.getElementById('paste').addEventListener('submit', (e) => {
  e.preventDefault();
  const ok = /^(https:\/\/|stremio:\/\/)/.test(document.getElementById('manifest').value.trim());
  document.getElementById('review').hidden = !ok;
  document.getElementById('note').textContent = ok
    ? 'An example addon. Orbit ships with none: no streams, no catalogs, no content.'
    : 'Orbit only installs addons over https (or a stremio:// link).';
});

// The bar: settles smaller once the page moves, and the red moon rests under the section you're reading.
const topEl = document.querySelector('.top'), links = document.getElementById('links'), moon = links.querySelector('.moon');
const linkFor = new Map([...links.querySelectorAll('a')].map((a) => [a.hash.slice(1), a]));
let current = null;
function moonTo(a) {
  if (a === current) return;
  current?.removeAttribute('aria-current');
  current = a;
  links.classList.toggle('has-moon', !!a);
  if (!a) return;
  a.setAttribute('aria-current', 'true');
  moon.style.setProperty('--moon-x', a.offsetLeft + a.offsetWidth / 2 + 'px');
}
// The steps light up as you read down, like chapters on a seek bar.
const steps = [...document.querySelectorAll('#steps li')], rail = document.getElementById('railFill');
let ticking = false;
function onScroll() {
  ticking = false;
  topEl.classList.toggle('scrolled', scrollY > 40);
  const mid = innerHeight * 0.45;
  let here = null;
  for (const id of linkFor.keys()) {
    const r = document.getElementById(id).getBoundingClientRect();
    if (r.top <= mid && r.bottom > mid) here = linkFor.get(id);
  }
  moonTo(here);
  const box = rail.parentElement.getBoundingClientRect();
  const line = innerHeight * 0.6;
  steps.forEach((li) => li.classList.toggle('played', li.getBoundingClientRect().top < line));
  rail.parentElement.parentElement.style.setProperty('--played', Math.max(0, Math.min(100, (line - box.top) / box.height * 100)) + '%');
}
addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
addEventListener('resize', () => { const a = current; current = null; moonTo(a); onScroll(); });
onScroll();

const STILL = [
  { sky: ['#1b1530', '#7a3f52', '#f0a36a'], hills: ['#5a2c3e', '#3a1d2c', '#22121c'], water: '#3b2230', x: 0.66 },
  { sky: ['#0e1a2c', '#2f5a6e', '#a8d0c4'], hills: ['#28485a', '#1a3040', '#0f1c26'], water: '#1c3040', x: 0.3 },
  { sky: ['#2a1206', '#a0441c', '#ffcf7a'], hills: ['#6a2a14', '#45190c', '#260d06'], water: '#40180c', x: 0.5 },
  { sky: ['#140c24', '#4a2a6a', '#d08ac0'], hills: ['#3a2050', '#26143a', '#160a22'], water: '#2a1838', x: 0.4 },
];
// A made-up film still for the player: a dusk sky, a low sun, hills in layers and the light on the water.
function still(w, h, P = STILL[0]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, h * 0.62);
  sky.addColorStop(0, P.sky[0]); sky.addColorStop(0.55, P.sky[1]); sky.addColorStop(1, P.sky[2]);
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  const sx = w * P.x, sun = g.createRadialGradient(sx, h * 0.6, 0, sx, h * 0.6, w * 0.32);
  sun.addColorStop(0, 'rgba(255, 226, 170, 0.95)'); sun.addColorStop(0.08, 'rgba(255, 196, 130, 0.7)'); sun.addColorStop(1, 'rgba(255, 150, 100, 0)');
  g.fillStyle = sun; g.fillRect(0, 0, w, h);
  const hills = [[P.hills[0], 0.56, 0.05, 2.1 + P.x], [P.hills[1], 0.6, 0.06, 3.4 + P.x], [P.hills[2], 0.64, 0.045, 5.3]];
  hills.forEach(([col, base, amp, f]) => {
    g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += 4) { const u = x / w; g.lineTo(x, h * (base - amp * (Math.sin(u * f * 3.1 + f) * 0.6 + Math.sin(u * f * 7.3) * 0.4))); }
    g.lineTo(w, h); g.closePath(); g.fillStyle = col; g.fill();
  });
  const water = g.createLinearGradient(0, h * 0.66, 0, h);
  water.addColorStop(0, P.water); water.addColorStop(1, '#0e0a10');
  g.fillStyle = water; g.fillRect(0, h * 0.66, w, h * 0.34);
  // The sun's path on the water: broken, uneven glints, softened so they don't read as stripes.
  g.filter = `blur(${Math.max(1, w / 480)}px)`;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = h * 0.67; y < h; y += 2) {
    const k = (y - h * 0.66) / (h * 0.34);
    for (let n = 0; n < 3; n++) {
      const half = w * (0.004 + 0.03 * k) * (0.4 + rnd()), off = (rnd() - 0.5) * w * (0.02 + 0.12 * k);
      g.fillStyle = `rgba(255, 205, 150, ${0.5 * (1 - k) * rnd()})`; g.fillRect(sx + off - half, y, half * 2, 1.2);
    }
  }
  g.filter = 'none';
  return c.toDataURL('image/jpeg', 0.9);
}

// New in 0.2.0: the Stage player. The "film" is drawn like the Home art; A and B do what they do in the app.
(() => {
  document.getElementById('pArt').style.backgroundImage = `url(${still(960, 540)})`;
  const more = document.getElementById('pMore');
  STILL.slice(1).forEach((P) => {
    const t = document.createElement('i'); t.style.backgroundImage = `url(${still(192, 108, P)})`; more.appendChild(t);
  });
  const seek = document.getElementById('seek'), toast = document.getElementById('pToast'), about = document.getElementById('pAbout');
  const keyA = document.getElementById('keyA'), keyB = document.getElementById('keyB');
  const LENGTH = 118 * 60, AT = 42 * 60 + 10;
  const fmt = (s) => `${Math.floor(s / 3600) ? Math.floor(s / 3600) + ':' : ''}${String(Math.floor(s / 60) % 60).padStart(Math.floor(s / 3600) ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
  const mark = (s, isNew) => {
    const m = document.createElement('i'); m.className = 'mo' + (isNew ? ' new' : ''); m.style.left = (s / LENGTH) * 100 + '%'; seek.appendChild(m);
  };
  // Two moments already saved earlier in the film.
  mark(9 * 60 + 40); mark(27 * 60 + 5);
  // The film is paused, so B always saves the same second: one new mark, however often it's pressed.
  let timer = 0, saved = false;
  keyB.addEventListener('click', () => {
    if (!saved) { saved = true; mark(AT, true); }
    toast.textContent = `Moment saved at ${fmt(AT)}`;
    toast.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => toast.classList.remove('on'), 1800);
  });
  keyA.addEventListener('click', () => {
    about.hidden = !about.hidden;
    keyA.setAttribute('aria-pressed', String(!about.hidden));
  });
})();

// The bar's Download gets the file for this computer: the installer on Windows, the .dmg on a Mac.
// Anything else (Linux, phones, an iPad that says it's a Mac) keeps the Releases page.
(() => {
  const a = document.getElementById('dlTop'); if (!a) return;
  const ua = navigator.userAgent, os = (navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();
  const BASE = 'https://github.com/fusnk/orbit/releases/latest/download/';
  if (/win/.test(os) || /Windows NT/.test(ua)) a.href = BASE + 'Orbit_0.2.0_x64-setup.exe';
  else if ((/mac/.test(os) || /Macintosh/.test(ua)) && navigator.maxTouchPoints < 2) a.href = BASE + 'Orbit_0.2.0_universal.dmg';
})();
