/**
 * Custom CSS (Theme Studio → Code) in the real page: what a theme file can't do (reach the network, however its
 * url is written or wherever in the sheet it hides) and what it must be able to do (change the variables the cheat
 * sheet lists, and style the class names it lists, in every Look).
 */
import { expect, test, type Page } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

/** Shows `css` as Theme Studio does, then waits for a layout and the pictures it may have asked for. */
const apply = (page: Page, css: string) =>
  page.evaluate(async (css) => {
    const { applyCustomCss } = (await import('/src/theme/custom-css.ts' as string)) as typeof import('../../src/theme/custom-css');
    applyCustomCss(css);
    document.body.getBoundingClientRect();
    await new Promise((resolve) => setTimeout(resolve, 120));
  }, css);

const E = (n: number) => `https://evil.test/${n}.png`;
/** Ways to have a theme fetch a picture (a tracking pixel the moment it's applied), each written to slip past a filter. */
const HOSTILE: string[] = [
  `body{background:url(${E(1)})}`,
  `body{background:u\\72l(${E(2)})}`,
  `body{background:\\75 rl(${E(3)})}`,
  `body{background:\\000075rl(${E(4)})}`,
  `body{background:URL("${E(5)}")}`,
  `body{background:url( "  ${E(6)}" )}`,
  `body{background-image:image-set("${E(7)}" 1x)}`,
  `body{background-image:-webkit-image-set(url(${E(8)}) 1x)}`,
  `body{background-image:image(url(${E(9)}))}`,
  `body{background:src("${E(10)}")}`,
  `body{background-image:cross-fade(url(${E(11)}) 50%, url(data:image/png;base64,iVBORw0KGgo=))}`,
  `body{background:light-dark(url(${E(12)}),red)}`,
  `body{cursor:url(${E(13)}),auto}`,
  `body{list-style-image:url(${E(14)})}`,
  `.card::before{content:url(${E(15)})}`,
  `body{border-image:url(${E(16)}) 30}`,
  `body{mask-image:url(${E(17)})}`,
  `body{-webkit-mask-box-image:url(${E(18)})}`,
  `body{shape-outside:url(${E(19)})}`,
  `body{filter:url(${E(20)}#f)}`,
  `body{clip-path:url(${E(21)}#p)}`,
  `body{offset-path:url(${E(22)}#p)}`,
  `body{background-image:url(${E(23)}) !important}`,
  `body{background:url(${E(24)}`,
  `body{background:url('dat\\61:x'),url(${E(25)})}`,
  `@font-face{font-family:evil;src:url(${E(26)})} *{font-family:evil}`,
  `@font-face{font-family:e2;src:local(x),url(${E(27)}) format("woff2")} *{font-family:e2}`,
  `@property --e{syntax:'<image>';inherits:true;initial-value:url(${E(28)})} body{background-image:var(--e)}`,
  `:root{--e:url(${E(29)})} body{background:var(--e)}`,
  `body{background:var(--none, url(${E(30)}))}`,
  `@media all{body{background:url(${E(31)})}}`,
  `@supports (display:grid){body{background:url(${E(32)})}}`,
  `@layer a{body{background:url(${E(33)})}}`,
  `@container (min-width:1px){body{background:url(${E(34)})}}`,
  `body{ .card{background:url(${E(35)})} }`,
  `@scope (body){ .card{background:url(${E(36)})} }`,
  `@starting-style{body{background:url(${E(37)})}}`,
  `@counter-style e{system:cyclic;symbols:url(${E(38)})} body{list-style:e}`,
  `@import url(${E(39)});`,
  `@page{background:url(${E(40)})}`,
  `@position-try --p{background:url(${E(41)})}`,
  `@function --f(){result:url(${E(42)})} body{background:--f()}`,
  `@keyframes k{from{background:url(${E(43)})}} body{animation:k 1s infinite}`,
  `body{background:url(data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cimage href='${E(44)}'/%3E%3C/svg%3E)}`,
  `body{background:url(https://evil.test/${'a'.repeat(5000)})}`,
];

test('no custom CSS reaches the network, however its url is written or hidden', async ({ page }) => {
  test.setTimeout(120_000);
  const fetched: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('evil.test')) fetched.push(request.url().slice(0, 40));
  });
  // Answered, so a fetch the filter let through is seen at once rather than after a failed lookup.
  await page.route('**/evil.test/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: '' }));
  await open(page, 'look=arc&room=home');
  const leaks: string[] = [];
  for (const [i, css] of HOSTILE.entries()) {
    fetched.length = 0;
    await apply(page, css);
    if (fetched.length) leaks.push(`${i + 1}: ${css.slice(0, 80)}`);
  }
  // All at once too, as one theme file.
  fetched.length = 0;
  await apply(page, HOSTILE.join('\n'));
  if (fetched.length) leaks.push('all at once');
  expect(leaks).toEqual([]);
});

test('malformed CSS is skipped rule by rule, keeping the rules around it', async ({ page }) => {
  await open(page, 'look=arc&room=home');
  await apply(page, ':root { --orbit-test-a: 1 } }}} @media { .x { color: } } ;;; @@@ { } ##bad { color: red } :root { --orbit-test-b: 2 } .card { color: rgb(1 2 }');
  const values = await page.evaluate(() => ['--orbit-test-a', '--orbit-test-b'].map((v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim()));
  expect(values).toEqual(['1', '2']);
});

/** The cheat sheet's variables, each with a value to set and what the page then shows (theme/custom-css.ts). */
const VARIABLES: [name: string, value: string, shown: string][] = [
  ['--color-accent', '#00ff00', '#00ff00'],
  ['--color-bg', '#330000', '#330000'],
  ['--color-panel', '#001133', '#001133'],
  ['--color-text', '#ffeeaa', '#ffeeaa'],
  ['--color-danger', '#ff00ff', '#ff00ff'],
  ['--font-ui', 'monospace', 'monospace'],
  ['--font-display', 'serif', 'serif'],
  ['--radius-card', '0px', '0px'],
  ['--poster-width', '111px', '111px'],
  ['--seek-height', '9px', '9px'],
];

for (const look of LOOKS) {
  test(`${look}: the cheat sheet's variables change what Orbit draws`, async ({ page }) => {
    await open(page, `look=${look}&room=home`);
    await apply(page, `:root { ${VARIABLES.map(([name, value]) => `${name}: ${value};`).join(' ')} }`);
    const shown = await page.evaluate((names) => names.map((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()), VARIABLES.map(([name]) => name));
    expect(Object.fromEntries(VARIABLES.map(([name], i) => [name, shown[i]]))).toEqual(Object.fromEntries(VARIABLES.map(([name, , value]) => [name, value])));
    // And they reach the page: the posters take the width, the accent paints the active page's mark.
    const poster = await page.locator('.outlet .poster-card .frame, .outlet .card .frame').filter({ visible: true }).first().evaluate((el) => getComputedStyle(el).borderTopLeftRadius);
    expect(poster).toBe('0px');
    // Orbit changing them afterwards (a new accent picked) doesn't undo them.
    await page.evaluate(() => document.documentElement.style.setProperty('--color-accent', '#123456'));
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim())).toBe('#00ff00');
  });

  test(`${look}: the cheat sheet names classes that are on screen`, async ({ page }) => {
    await open(page, `look=${look}&room=home&set.theme.css=${encodeURIComponent(JSON.stringify('/* */'))}`);
    await page.evaluate(() => window.orbitTest.go('settings'));
    await page.locator('.settings-nav-item[data-category="appearance"]').filter({ visible: true }).first().click();
    await page.locator('.studio-open-row button').filter({ visible: true }).first().click();
    await page.locator('#studio-tab-code').click();
    const groups = await page.locator('.studio-cheats dd').evaluateAll((dds) => dds.map((dd) => [...dd.querySelectorAll('code')].map((c) => c.textContent ?? '')));
    // Each looked for where it shows: the menu and the rows on Home, then a title page and the player.
    const missing = async (names: string[]) => page.evaluate((names) => names.filter((n) => !n.startsWith('--') && !document.querySelector(n)), names);
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.orbitTest.go('home'));
    expect(await missing([...groups[0]!, ...groups[2]!, '.hero', '.hero-title', '.hero-actions']), 'menu and Home').toEqual([]);
    await page.evaluate(() => window.orbitTest.openTitle('Blackwater County'));
    expect(await missing(groups[4]!), 'title page').toEqual([]);
    await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
    expect(await missing([...groups[5]!, ...groups[6]!]), 'player and seek bar').toEqual([]);
  });
}

// Plain rules win over Orbit's own, which are often more specific (`:root[data-nav='arc'] .rail-heading`): a theme
// maker writes `.rail-track { gap: 24px }` from the cheat sheet and expects it to show.
for (const look of LOOKS) {
  test(`${look}: plain custom rules beat Orbit's own, more specific ones`, async ({ page }) => {
    await open(page, `look=${look}&room=home`);
    await apply(page, '.rail-heading { letter-spacing: 3px } .rail-track { gap: 24px } .card-title { text-transform: uppercase }');
    const got = await page.evaluate(() => {
      const css = (selector: string) => getComputedStyle([...document.querySelectorAll(selector)].find((el) => el.checkVisibility()) ?? document.body);
      return { heading: css('.outlet .rail-heading').letterSpacing, gap: css('.outlet .rail-track').columnGap, title: css('.outlet .card-title').textTransform };
    });
    expect(got).toEqual({ heading: '3px', gap: '24px', title: 'uppercase' });
  });
}

test('an animation the theme sets still runs', async ({ page }) => {
  await open(page, 'look=arc&room=home');
  await apply(page, '@keyframes orbit-test-spin { from { opacity: 0.2 } to { opacity: 0.4 } } .outlet .hero { animation: orbit-test-spin 10s linear infinite paused; animation-delay: -5s }');
  expect(Number(await page.locator('.outlet .hero').first().evaluate((el) => getComputedStyle(el).opacity))).toBeCloseTo(0.3, 1);
});

test('legitimate tweaks apply: nesting, @media, @supports, :has() and a data: picture', async ({ page }) => {
  await open(page, 'look=arc&room=home');
  await apply(
    page,
    `.rail { .rail-heading { --orbit-test-nested: 3px } }
     @media (min-width: 1px) { .hero-title { text-transform: uppercase } }
     .rail:has(.card) { --orbit-test-has: yes }
     .hero { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E") }
     @supports (display: grid) { .rail-track { --orbit-test-supports: 24px } }`,
  );
  const got = await page.evaluate(() => {
    const css = (selector: string) => getComputedStyle(document.querySelector(selector)!);
    return {
      heading: css('.outlet .rail-heading').getPropertyValue('--orbit-test-nested').trim(),
      title: css('.outlet .hero-title').textTransform,
      has: css('.outlet .rail:has(.card)').getPropertyValue('--orbit-test-has').trim(),
      picture: css('.outlet .hero').backgroundImage.startsWith('url("data:'),
      gap: css('.outlet .rail-track').getPropertyValue('--orbit-test-supports').trim(),
    };
  });
  expect(got).toEqual({ heading: '3px', title: 'uppercase', has: 'yes', picture: true, gap: '24px' });
});
