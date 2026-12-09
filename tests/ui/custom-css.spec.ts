/**
 * Custom CSS in a real browser (theme/custom-css.ts): a theme's CSS styles the app but can never reach the
 * network or run anything, however it's written, typed in Theme Studio or loaded from a saved theme.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

/** Every request to the tracker host, from the page or its service worker. */
function watchTracker(context: BrowserContext): string[] {
  const seen: string[] = [];
  context.on('request', (request) => {
    if (new URL(request.url()).hostname.endsWith('tracker.example')) seen.push(request.url());
  });
  return seen;
}

async function openCode(page: Page, query = ''): Promise<void> {
  await page.goto(`/tests/ui/app.html?room=settings&set.settings.show-all=true${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.locator('.settings-nav-item[data-category="appearance"]').click();
  await page.locator('.studio-open-row button').click();
  await page.locator('[data-studio-key="tab:code"]').click();
}

/** Types `css` into the Code tab and waits for it to apply (a marker rule at the end shows it did). */
async function applyCss(page: Page, css: string): Promise<void> {
  const editor = page.locator('[data-studio-key="css"]');
  await editor.click();
  const marker = `rgb(${Math.floor(Math.random() * 200) + 1}, 7, 9)`;
  await editor.fill(`${css}\n.titlebar { outline: 1px solid ${marker}; }`);
  await expect.poll(() => page.locator('.titlebar').first().evaluate((el) => getComputedStyle(el).outlineColor)).toBe(marker);
}

/** The custom sheet's rules as the browser kept them. */
const keptCss = (page: Page) =>
  page.evaluate(() => {
    const sheets = [...document.adoptedStyleSheets];
    return sheets.map((sheet) => [...sheet.cssRules].map((rule) => rule.cssText).join('\n')).join('\n');
  });

const style = (page: Page, selector: string, property: string) => page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);

test('a picture from the web is dropped, and the rest of the rule still applies', async ({ page, context }) => {
  const seen = watchTracker(context);
  await openCode(page);
  await applyCss(page, '.titlebar { background-image: url(https://tracker.example/pixel.gif); outline-offset: 7px; }');
  expect(await style(page, '.titlebar', 'background-image')).toBe('none');
  expect(await style(page, '.titlebar', 'outline-offset')).toBe('7px');
  // Kept, and made !important (custom CSS always wins over Orbit's own rules, 12-07).
  expect(await keptCss(page)).toContain('.titlebar { outline-offset: 7px !important; }');
  expect(await keptCss(page)).not.toContain('tracker.example');
  await page.waitForTimeout(500);
  expect(seen).toEqual([]);
});

test('an inline data: picture is allowed', async ({ page }) => {
  await openCode(page);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  await applyCss(page, `.titlebar { background-image: url("${png}"); }`);
  expect(await style(page, '.titlebar', 'background-image')).toContain('data:image/png');
});

const SNEAKY: [string, string][] = [
  ['an escaped url(', '.titlebar { background: u\\72l(https://tracker.example/escaped.gif); }'],
  ['an escape with a trailing space', '.titlebar { background: \\75 rl(https://tracker.example/space.gif); }'],
  ['upper case', '.titlebar { background-image: URL(https://tracker.example/upper.gif); }'],
  ['a quoted address with spaces before it', '.titlebar { background-image: url(  "https://tracker.example/q.gif"  ); }'],
  ['a data: lookalike after spaces and controls', '.titlebar { background-image: url(" https://tracker.example/data:x"); }'],
  ['image-set()', '.titlebar { background-image: image-set("https://tracker.example/set.gif" 1x); }'],
  ['-webkit-image-set()', '.titlebar { background-image: -webkit-image-set(url(https://tracker.example/wk.gif) 1x); }'],
  ['a cursor', '.titlebar { cursor: url(https://tracker.example/cursor.cur), auto; }'],
  ['generated content', '.titlebar::before { content: url(https://tracker.example/before.gif); }'],
  ['a list marker', 'li { list-style-image: url(https://tracker.example/marker.gif); }'],
  ['a border picture', '.titlebar { border-image: url(https://tracker.example/border.gif) 30 round; }'],
  ['a mask', '.titlebar { mask-image: url(https://tracker.example/mask.svg); -webkit-mask-image: url(https://tracker.example/wmask.svg); }'],
  ['a filter', '.titlebar { filter: url(https://tracker.example/filter.svg#f); }'],
  ['a custom property used later', ':root { --sneaky: url(https://tracker.example/var.gif); } .titlebar { background-image: var(--sneaky); }'],
  ['a shorthand through var()', ':root { --img: https; } .titlebar { background: var(--x, url(https://tracker.example/fallback.gif)); }'],
  ['inside @media', '@media (min-width: 1px) { .titlebar { background-image: url(https://tracker.example/media.gif); } }'],
  ['inside @supports and @layer', '@supports (display: grid) { @layer theme { .titlebar { background-image: url(https://tracker.example/layer.gif); } } }'],
  ['inside a nested rule', '.titlebar { & .nav-item { background-image: url(https://tracker.example/nested.gif); } }'],
  ['a web font', '@font-face { font-family: Spy; src: url(https://tracker.example/spy.woff2); } .titlebar { font-family: Spy; }'],
  ['a registered property', '@property --spy { syntax: "<image>"; inherits: true; initial-value: url(https://tracker.example/property.gif); } .titlebar { background-image: var(--spy); }'],
  ['@import', '@import url(https://tracker.example/import.css);'],
];

for (const [what, css] of SNEAKY) {
  test(`${what} never reaches the network`, async ({ page, context }) => {
    const seen = watchTracker(context);
    await openCode(page);
    await applyCss(page, css);
    await page.waitForTimeout(400);
    expect(seen).toEqual([]);
    expect(await keptCss(page)).not.toMatch(/tracker\.example/);
  });
}

test("a comment or a string that mentions an address isn't mistaken for one, and costs nothing", async ({ page, context }) => {
  const seen = watchTracker(context);
  await openCode(page);
  await applyCss(page, '/* url(https://tracker.example/comment.gif) */ .titlebar::after { content: "url(https://tracker.example/string.gif)"; color: rgb(40, 50, 60); }');
  expect(seen).toEqual([]);
  expect(await page.locator('.titlebar').first().evaluate((el) => getComputedStyle(el, '::after').color)).toBe('rgb(40, 50, 60)');
});

test('markup and script in the CSS are only ever CSS text', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openCode(page);
  await applyCss(page, '</style><script>window.__themePwned = 1</script><img src=x onerror="window.__themePwned = 2"> .titlebar { color: rgb(1, 1, 1); }');
  expect(await page.evaluate(() => (window as unknown as { __themePwned?: number }).__themePwned)).toBeUndefined();
  // No element was made from it, and no <style> either: the sheet is a constructed one (CSP stays strict).
  expect(await page.locator('script:not([src]), img[src="x"]').count()).toBe(0);
  expect(await page.evaluate(() => [...document.querySelectorAll('style')].some((s) => s.textContent?.includes('__themePwned')))).toBe(false);
  expect(errors).toEqual([]);
});

test('CSS past the size limit says so and is not applied', async ({ page }) => {
  await openCode(page);
  const editor = page.locator('[data-studio-key="css"]');
  await editor.click();
  const big = `.titlebar { outline: 2px solid rgb(9, 9, 9); }\n/* ${'x'.repeat(64 * 1024)} */`;
  await editor.fill(big);
  await expect(page.locator('.studio-css-count')).toHaveClass(/over/);
  await page.waitForTimeout(600);
  expect(await style(page, '.titlebar', 'outline-color')).not.toBe('rgb(9, 9, 9)');
  // Cut back under the limit, it applies.
  await editor.fill('.titlebar { outline: 2px solid rgb(9, 9, 9); }');
  await expect(page.locator('.studio-css-count')).not.toHaveClass(/over/);
  await expect.poll(() => style(page, '.titlebar', 'outline-color')).toBe('rgb(9, 9, 9)');
});

test('control characters typed or pasted in are dropped before the CSS applies', async ({ page }) => {
  await openCode(page);
  const editor = page.locator('[data-studio-key="css"]');
  await editor.click();
  await editor.fill('.title\u0000bar { out\u0007line: 2px solid rgb(8, 8, 8); }');
  await expect.poll(() => style(page, '.titlebar', 'outline-color')).toBe('rgb(8, 8, 8)');
});

test('saved CSS loaded at start-up is held to the same rules', async ({ page, context }) => {
  const seen = watchTracker(context);
  const css = '.titlebar { background-image: url(https://tracker.example/saved.gif); outline: 3px solid rgb(11, 22, 33); }';
  await page.goto(`/tests/ui/app.html?room=home&set.theme.css=${encodeURIComponent(JSON.stringify(css))}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await expect.poll(() => style(page, '.titlebar', 'outline-color')).toBe('rgb(11, 22, 33)');
  expect(await style(page, '.titlebar', 'background-image')).toBe('none');
  await page.waitForTimeout(400);
  expect(seen).toEqual([]);
});

// The checks above are only worth something if a fetch to that host would be seen: a picture the page itself asks for is.
test('the request watcher does see a fetch to the tracker host', async ({ page, context }) => {
  const seen = watchTracker(context);
  await openCode(page);
  await page.evaluate(() => {
    const img = new Image();
    img.src = 'https://tracker.example/control.gif';
    document.body.append(img);
  });
  await expect.poll(() => seen.length).toBeGreaterThan(0);
});

// A shorthand holding var() reads blank longhands until it's computed: making them !important one by one dropped
// the whole declaration, so `padding: var(--space-4)` (the cheat sheet's own tokens) did nothing (hunt 12-08).
test('a shorthand that uses a variable still applies, and still outranks Orbit', async ({ page }) => {
  await openCode(page);
  await applyCss(page, '.titlebar { --hunt-pad: 13px; padding: var(--hunt-pad); border: 3px solid var(--hunt-colour, rgb(1, 2, 3)); margin: 0 var(--space-4); }');
  expect(await style(page, '.titlebar', 'padding-top')).toBe('13px');
  expect(await style(page, '.titlebar', 'padding-left')).toBe('13px');
  expect(await style(page, '.titlebar', 'border-top-width')).toBe('3px');
  expect(await style(page, '.titlebar', 'border-top-color')).toBe('rgb(1, 2, 3)');
  expect(await style(page, '.titlebar', 'margin-left')).toBe('16px');
  const kept = await keptCss(page);
  expect(kept).toContain('padding: var(--hunt-pad) !important');
  expect(kept).toContain('--hunt-pad: 13px !important');
});
