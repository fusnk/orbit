/**
 * Every Look in the combinations the overlap check (overlap.spec.ts) leaves out: right to left (Arabic), each
 * interface scale a big screen uses (125%, 150%) and the smallest window, over the screens a theme changes most:
 * Home, a title page, Settings → Appearance, each Theme Studio tab and the player with its menus open. sweep.ts
 * finds what's drawn over something else, cut by its box or the window, or cut short with "…".
 *
 * Geometry can't see colour, so a second test checks what each colour theme does to the one control every Look
 * leads with: the banner's Play button must stand out on the artwork in every theme, light ones included.
 *
 * `LOOKS_STRESS_SHOTS=1` also saves every screen to test-results/looks-stress/, to look through by eye.
 */
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { fittedScale } from '../../src/theme/scale-fit';
import { findLayoutProblems, type Problem } from './sweep';

/** src/theme/looks.ts LOOK_IDS and src/theme/palette.ts PRESETS (importing them here would bring the app's CSS into Node). */
const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];
const THEMES: string[] = ['dark', 'black', 'amoled', 'light', 'midnight', 'ember', 'sky', 'nord', 'stremio', 'royal', 'dracula', 'forest', 'noir', 'crimson', 'afterglow', 'glass'];
const ENV = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const SHOTS = !!ENV.LOOKS_STRESS_SHOTS;
const STILL = '*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }';

type Setup = { label: string; width: number; height: number; scale: number; lang: string };
/** The window as Windows gives it (CSS pixels at 100%), the scale picked, and the language. */
const SETUPS: Setup[] = [
  { label: 'Arabic 960×600', width: 960, height: 600, scale: 100, lang: 'ar' },
  { label: 'Arabic 2560×1440 at 150%', width: 2560, height: 1440, scale: 150, lang: 'ar' },
  { label: 'Hebrew 1920×1080 at 125%', width: 1920, height: 1080, scale: 125, lang: 'he' },
  { label: '2560×1440 at 150%', width: 2560, height: 1440, scale: 150, lang: 'en' },
  { label: '1920×1080 at 125%', width: 1920, height: 1080, scale: 125, lang: 'en' },
];

/** Drawn over on purpose (overlap.spec.ts keeps the reasons). */
const ACCEPTED: { kind: Problem['kind']; what: string }[] = [
  { kind: 'overlap', what: 'span.player-tip-label' },
  { kind: 'overlap', what: 'kbd "' },
  { kind: 'truncated', what: 'span.episode-title' },
  { kind: 'overlap', what: 'span.seek-fill × span.seek-knob' },
  { kind: 'truncated', what: 'span.card-title' },
  { kind: 'overlap', what: 'span.rail-heading-top "Top 10" × span.rail-heading-rest' },
];

const settle = (page: Page) => page.evaluate(() => window.orbitTest.settled(4000));
const frames = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const shown = (page: Page, selector: string) => page.locator(selector).filter({ visible: true }).first();

async function open(page: Page, query: string, setup: Setup): Promise<void> {
  // The fixture can't zoom the page as a scale does: the page is laid out at the size the zoom leaves (overlap.spec.ts).
  const zoom = fittedScale(setup.scale, setup.width, setup.height) / 100;
  await page.setViewportSize({ width: Math.round(setup.width / zoom), height: Math.round(setup.height / zoom) });
  await page.goto(`/tests/ui/app.html?${query}&lang=${setup.lang}&set.appearance=${encodeURIComponent(JSON.stringify({ scale: setup.scale }))}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.addStyleTag({ content: STILL });
  // The pointer away from the window buttons (at 0,0 it hovers Close in right to left).
  await page.mouse.move(Math.round(setup.width / zoom / 2), Math.round(setup.height / zoom / 2));
}

/** What's wrong on screen now, as "where: kind: what" lines; the screen is attached outlined where wrong. */
async function check(page: Page, info: TestInfo, where: string): Promise<string[]> {
  await frames(page);
  // The Stage player's menus are popovers over its bar: what they cover is covered on purpose (overlap.spec.ts).
  const menu = await page.evaluate(() => document.querySelector('.player[data-layout="stage"] .player-panel:not([hidden])')?.getBoundingClientRect().toJSON() as Problem['boxes'][number] | undefined);
  const inMenu = (b: Problem['boxes'][number]) => !!menu && b.x >= menu.x - 1 && b.y >= menu.y - 1 && b.x + b.width <= menu.x + menu.width + 1 && b.y + b.height <= menu.y + menu.height + 1;
  const problems = (await page.evaluate(findLayoutProblems)).filter((p) => !ACCEPTED.some((a) => a.kind === p.kind && p.what.includes(a.what)) && !(p.kind === 'overlap' && p.boxes.some(inMenu) && !p.boxes.every(inMenu)));
  if (SHOTS) await page.screenshot({ path: `test-results/looks-stress/${where.replace(/[^\w-]+/g, '-')}.png` });
  if (problems.length) {
    await page.evaluate((boxes) => {
      for (const b of boxes) {
        const el = document.createElement('div');
        el.className = 'sweep-outline';
        el.style.cssText = `position:fixed;left:${b.x}px;top:${b.y}px;width:${b.width}px;height:${b.height}px;outline:2px solid red;outline-offset:-1px;z-index:2147483647;pointer-events:none`;
        document.body.append(el);
      }
    }, problems.flatMap((p) => p.boxes));
    const file = info.outputPath(`${where.replace(/[^\w-]+/g, '-')}.png`);
    await page.screenshot({ path: file });
    await info.attach(`${where}.png`, { path: file, contentType: 'image/png' });
    await page.evaluate(() => document.querySelectorAll('.sweep-outline').forEach((el) => el.remove()));
  }
  return problems.map((p) => `${where}: ${p.kind}: ${p.what}`);
}

/** A show's subtitle tracks, so the bar has its Subtitles button too. */
const TRACKS = [
  { id: 1, kind: 'audio', title: null, lang: 'eng', codec: 'eac3', channels: 6, selected: true, secondary: false, external: false, default: true, forced: false },
  { id: 1, kind: 'sub', title: 'English', lang: 'eng', codec: 'subrip', channels: null, selected: true, secondary: false, external: false, default: true, forced: false },
];

/** Each screen: its name and how to get there from the last; false when this Look doesn't have it. */
type Step = [name: string, run: (page: Page) => Promise<boolean | void>];
const STEPS: Step[] = [
  ['home', () => Promise.resolve()],
  ['title page', (page) => page.evaluate(() => window.orbitTest.openTitle('Blackwater County'))],
  ['settings appearance', async (page) => {
    await page.evaluate(() => window.orbitTest.go('settings'));
    await shown(page, '.settings-nav-item[data-category="appearance"]').click();
    await settle(page);
  }],
  ['theme studio look', async (page) => {
    await shown(page, '.studio-open-row button').click();
    await settle(page);
  }],
  ...(['layout', 'code'] as const).map((tab): Step => [`theme studio ${tab}`, async (page) => {
    await shown(page, `#studio-tab-${tab}`).click();
    await settle(page);
  }]),
  ['player', async (page) => {
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
    await expect(page.locator('.player.started')).toBeVisible();
    await page.evaluate(async (tracks) => {
      const open = window.orbitTest.calls.filter(([cmd]) => cmd === 'player_open').at(-1);
      await window.orbitTest.emit('player://event', { load: (open?.[1] as { load: number }).load, kind: 'tracks', tracks });
    }, TRACKS);
    await controls(page);
  }],
  // By class, not label: the labels are in the language under test.
  ...([['settings', '.stage-more'], ['subtitles', '.cinema-icon'], ['episodes', '.has-label.cinema-extra:not(.stage-speed)']] as const).map(([name, selector]): Step => [`player ${name} menu`, async (page) => {
    await page.evaluate(() => document.querySelectorAll<HTMLElement>('.player-panel').forEach((p) => (p.hidden = true)));
    await controls(page);
    const button = shown(page, `.player ${selector}`);
    if (!(await button.count())) return false;
    await button.click();
    await settle(page);
  }]),
];

/** Controls showing: the pointer on the bottom bar. */
async function controls(page: Page): Promise<void> {
  const bar = await shown(page, '.player-bottom').boundingBox();
  if (bar) await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height - 10);
  await frames(page);
}

test.describe.configure({ timeout: 300_000 });

for (const look of LOOKS) {
  for (const setup of SETUPS) {
    test(`${look}, ${setup.label}: nothing drawn over, cut off or cut short`, async ({ page }, info) => {
      await open(page, `look=${look}&room=home`, setup);
      const found: string[] = [];
      const missing: string[] = [];
      for (const [name, run] of STEPS) {
        const where = `${look} ${setup.label} › ${name}`;
        if ((await run(page)) === false) {
          missing.push(where);
          continue;
        }
        found.push(...(await check(page, info, where)));
      }
      if (missing.length) info.annotations.push({ type: 'not shown here', description: missing.join('\n') });
      expect(found).toEqual([]);
    });
  }
}

// The check is the test that it finds what it's for, right to left too: the player's Next button moved onto the
// Episodes button beside it must be reported.
test('the check finds two player buttons drawn over each other, right to left', async ({ page }, info) => {
  await open(page, 'look=arc&room=home', SETUPS[0]!);
  await STEPS.find(([name]) => name === 'player')![1](page);
  expect(await check(page, info, 'canary before')).toEqual([]);
  await page.addStyleTag({ content: '.player .layout-next-button { translate: -70px 0; }' });
  // Named by their Arabic labels: Next episode (الحلقة التالية) and Episodes (الحلقات).
  const found = await check(page, info, 'canary');
  expect(found.some((line) => /overlap/.test(line) && line.includes('الحلقة التالية') && line.includes('"الحلقات"'))).toBe(true);
});

/** WCAG's contrast ratio between two CSS colours (rgb()/rgba(), as computed). */
function contrast(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
      const s = Number(v) / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

// The banner's and the title page's art is always darkened under their words, light themes included (home.css,
// detail.css: --hero-fade #0b0a09). The button they lead with must stand out from that dark: in Light and Sky its
// fill was the theme's dark text colour (1.2:1 against it), so Play sank into the picture.
const ON_ART = 'rgb(11, 10, 9)';
for (const look of LOOKS) {
  test(`${look}: the banner's and the title page's Play stands out on the art in every colour theme`, async ({ page }) => {
    const weak: string[] = [];
    for (const theme of THEMES) {
      await open(page, `look=${look}&theme=${theme}&room=home`, { label: '', width: 1600, height: 900, scale: 100, lang: 'en' });
      for (const [where, selector] of [['banner', '.outlet .hero .hero-actions .button.primary'], ['title page', '.outlet .detail-hero .button.primary']] as const) {
        if (where === 'title page') await page.evaluate(() => window.orbitTest.openTitle('Blackwater County'));
        const button = page.locator(selector).filter({ visible: true }).first();
        if (!(await button.count())) continue;
        // A gradient fill (Afterglow's copper) is read by its first colour.
        const fill = await button.evaluate((el) => {
          const style = getComputedStyle(el);
          return /rgba?\([^)]*\)/.exec(style.backgroundImage)?.[0] ?? style.backgroundColor;
        });
        const ratio = contrast(fill, ON_ART);
        if (ratio < 3) weak.push(`${theme} ${where}: ${fill} is ${ratio.toFixed(1)}:1 on the art`);
      }
    }
    expect(weak).toEqual([]);
  });
}

// Crimson's title page (Panel) and the player's info sheet list the cast and who made it in the interface's
// language. dir=auto on the list read its first name and laid an Arabic list out left to right: its "و" landed on
// the wrong side of the names and they ran together ("BrennanMei Moreau"); the genres were joined by a Latin ", ".
test('right to left, the Panel title page lists names and genres the Arabic way', async ({ page }) => {
  await open(page, 'look=crimson&room=home', { label: '', width: 1920, height: 1080, scale: 100, lang: 'ar' });
  await page.evaluate(() => window.orbitTest.openTitle('Blackwater County'));
  const lines = await page.locator('.outlet .pn-about-end .pn-line dd').filter({ visible: true }).evaluateAll((dds) =>
    // The list and what holds it run right to left; only each name or genre (a link of its own) may run its own way.
    dds.map((dd) => ({ direction: [dd, ...dd.querySelectorAll(':scope > :not(button)')].map((el) => getComputedStyle(el).direction).find((d) => d !== 'rtl') ?? 'rtl', text: dd.textContent ?? '' })),
  );
  expect(lines.length).toBeGreaterThan(1);
  for (const line of lines) {
    expect(line.direction, line.text).toBe('rtl');
    expect(line.text, 'no Latin comma between Arabic words').not.toMatch(/,/);
  }
});
