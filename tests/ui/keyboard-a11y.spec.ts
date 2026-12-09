/**
 * Keyboard-only and controller use of the whole app, in every Look (app-fixture.ts): every page can be walked with
 * the arrows without a dead end or focus falling off the page, every control shows where focus is, dialogs keep
 * Tab inside and give focus back when they close, every player layout's controls can be reached and left again,
 * and a controller's Start opens the command palette. The walks are breadth-first over the arrow keys: each
 * control reached is focused again and pressed in all four directions.
 *
 * Its own file (other specs cover single journeys in navigation.spec.ts): these sweep every page and Look.
 */
import { expect, test, type Page } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'] as const;
const PRESETS = ['orbit', 'minimal', 'streaming', 'theater', 'cinema', 'compact', 'floating', 'tv', 'arc', 'stage'] as const;
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] as const;

async function openApp(page: Page, query: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.evaluate(() => window.orbitTest.settled(6000));
}

/** A control as a test failure names it. */
const NAME = `(el) => el && el !== document.body ? el.tagName.toLowerCase() + '.' + String(el.className).split(' ').slice(0, 2).join('.') + ' [' + (el.getAttribute('aria-label') || el.title || el.textContent || '').trim().slice(0, 40) + ']' : 'nothing'`;

interface Walk {
  reached: number;
  /** Controls no arrow moves away from. */
  deadEnds: string[];
  /** Presses that left focus on nothing, or on something that doesn't show. */
  lost: string[];
  /** Names of the controls reached. */
  names: Set<string>;
}

/**
 * Walks the arrows breadth-first from what has focus, up to `cap` controls. `scope`: only controls inside it count
 * as reached (the player). Controls are told apart by element; one redrawn meanwhile is a new one.
 */
async function walk(page: Page, cap: number): Promise<Walk> {
  await page.evaluate(() => {
    const w = window as unknown as { __ids: WeakMap<Element, number>; __nodes: Element[]; __id(el: Element | null): number };
    w.__ids = new WeakMap();
    w.__nodes = [];
    w.__id = (el) => {
      if (!el || el === document.body) return -1;
      if (!w.__ids.has(el)) {
        w.__ids.set(el, w.__nodes.length);
        w.__nodes.push(el);
      }
      return w.__ids.get(el)!;
    };
  });
  const id = () => page.evaluate(() => (window as unknown as { __id(el: Element | null): number }).__id(document.activeElement));
  const first = await id();
  const seen = new Set([first]);
  const queue = [first];
  const walked: Walk = { reached: 0, deadEnds: [], lost: [], names: new Set() };
  while (queue.length && seen.size <= cap) {
    const at = queue.shift()!;
    if (at < 0) continue;
    let moved = false;
    let tried = 0;
    for (const key of ARROWS) {
      const refocused = await page.evaluate((at) => {
        const el = (window as unknown as { __nodes: HTMLElement[] }).__nodes[at];
        if (!el?.isConnected || !el.getClientRects().length) return false;
        el.focus({ preventScroll: false, focusVisible: true } as FocusOptions);
        return document.activeElement === el;
      }, at);
      // Redrawn or gone meanwhile (a row filled in): nothing to learn from it.
      if (!refocused) break;
      tried += 1;
      await page.keyboard.press(key);
      const to = (await page.evaluate(`(() => {
        const a = document.activeElement;
        const shows = !!a && a !== document.body && a.getClientRects().length > 0 && a.checkVisibility({ visibilityProperty: true }) && !a.closest('[inert], [hidden]');
        return { id: window.__id(a), shows, name: (${NAME})(a), from: (${NAME})(window.__nodes[${at}]) };
      })()`)) as { id: number; shows: boolean; name: string; from: string };
      if (to.id !== at) moved = true;
      if (!to.shows) walked.lost.push(`${key} from ${to.from} → ${to.name}`);
      if (to.id >= 0 && !seen.has(to.id)) {
        seen.add(to.id);
        queue.push(to.id);
      }
    }
    if (tried === ARROWS.length && !moved) walked.deadEnds.push(await page.evaluate(`(${NAME})(window.__nodes[${at}])`));
  }
  walked.reached = seen.size;
  for (const name of (await page.evaluate(`window.__nodes.map((el) => (${NAME})(el))`)) as string[]) walked.names.add(name);
  return walked;
}

// ── Pages ──

const PAGES = ['room=home', 'room=movies', 'room=library', 'room=search', 'room=live', 'room=settings', 'room=home&title=Blackwater County', 'room=home&title=The Last Harbor'] as const;

test.describe('arrow keys on every page', () => {
  for (const look of LOOKS) {
    test(`${look}: no dead ends, focus never lost`, async ({ page }) => {
      test.setTimeout(240_000);
      for (const query of PAGES) {
        await openApp(page, `${query}&look=${look}`);
        // From nothing: the first press lands on the page.
        await page.keyboard.press('ArrowDown');
        const walked = await walk(page, 60);
        expect(walked.reached, `${query}: the arrows reach the page`).toBeGreaterThan(5);
        expect(walked.deadEnds, `${query}: controls no arrow leaves`).toEqual([]);
        expect(walked.lost, `${query}: presses that lost focus`).toEqual([]);
      }
    });
  }
});

test.describe('every control shows keyboard focus', () => {
  for (const look of LOOKS) {
    test(`${look}: something changes on every control the keyboard focuses`, async ({ page }) => {
      test.setTimeout(180_000);
      for (const query of PAGES) {
        await openApp(page, `${query}&look=${look}`);
        await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
        // A real key press, so focus moved next counts as the keyboard's (:focus-visible).
        await page.keyboard.press('Shift');
        const unseen = await page.evaluate(() => {
          const props = ['box-shadow', 'background-color', 'background-image', 'border-color', 'color', 'transform', 'opacity', 'filter', 'text-decoration-line', 'scale', 'translate'];
          // A transparent outline is the high-contrast fallback (styles.css), not something that shows.
          const outline = (c: CSSStyleDeclaration) => (c.outlineStyle === 'none' || parseFloat(c.outlineWidth) === 0 || /rgba\(0, 0, 0, 0\)|transparent/.test(c.outlineColor) ? '' : c.outlineColor);
          const look = (el: Element) => {
            const own = [getComputedStyle(el), getComputedStyle(el, '::before'), getComputedStyle(el, '::after')].map((c) => props.map((p) => c.getPropertyValue(p)).join('|') + outline(c)).join('#');
            const inner = [...el.querySelectorAll('*')].slice(0, 12).map((c) => { const s = getComputedStyle(c); return s.boxShadow + s.opacity + s.color + s.backgroundColor + s.transform + outline(s); }).join(';');
            // Some draw focus on the box around them (a text field's frame).
            const around = [el.parentElement, el.parentElement?.parentElement].map((p) => { if (!p) return ''; const s = getComputedStyle(p); return s.boxShadow + outline(s) + s.backgroundColor + s.borderColor; }).join(';');
            return own + inner + around;
          };
          const out: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')) {
            if (el.closest('[inert], [hidden], [data-nav-skip], [aria-hidden="true"]') || (el as HTMLButtonElement).disabled) continue;
            if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
            const box = el.getBoundingClientRect();
            if (box.width < 2 || box.height < 2) continue;
            (document.activeElement as HTMLElement | null)?.blur();
            const before = look(el);
            el.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
            if (document.activeElement !== el) continue;
            if (look(el) === before) out.push(`${el.className} [${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}]`);
          }
          return out;
        });
        expect(unseen, `${query}: focused, these look the same as before`).toEqual([]);
      }
    });
  }

  test("Glass's mood chips show the ring with Reduce visual effects on", async ({ page }) => {
    await openApp(page, 'room=home&look=glass&set.appearance={"effects":"reduced"}');
    const chip = page.locator('.mood-chip:not([aria-pressed="true"])').filter({ visible: true }).first();
    await chip.focus();
    await page.keyboard.press('Shift');
    expect(await chip.evaluate((el) => getComputedStyle(el).boxShadow)).toContain('0px 0px 0px 4px');
  });
});

// ── Screen readers ──

test.describe('every control has a name', () => {
  for (const look of LOOKS) {
    test(`${look}: buttons, links and fields are named`, async ({ page }) => {
      test.setTimeout(120_000);
      for (const query of PAGES) {
        await openApp(page, `${query}&look=${look}`);
        const nameless = await page.evaluate(() => {
          const label = (el: HTMLElement) => {
            const by = el.getAttribute('aria-labelledby');
            if (by) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join('').trim();
            if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
              return (el.getAttribute('aria-label') || [...(el.labels ?? [])].map((l) => l.textContent).join('') || el.getAttribute('placeholder') || el.title || '').trim();
            }
            // Its text as a screen reader reads it: not innerText, which is empty for a row the page isn't drawing yet.
            const text = [...el.querySelectorAll<HTMLElement>('*')].some((c) => c.getAttribute('aria-hidden') === 'true') ? [...el.childNodes].map((n) => (n instanceof HTMLElement && n.getAttribute('aria-hidden') === 'true' ? '' : (n.textContent ?? ''))).join('') : el.textContent;
            return (el.getAttribute('aria-label') || text || el.title || el.querySelector('img[alt]')?.getAttribute('alt') || '').trim();
          };
          return [...document.querySelectorAll<HTMLElement>('button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="slider"], [role="switch"]')]
            .filter((el) => !el.closest('[inert], [hidden], [aria-hidden="true"]') && el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length)
            .filter((el) => !label(el))
            .map((el) => `${el.tagName.toLowerCase()}.${String(el.className)} ${el.dataset.focusId ?? ''}`);
        });
        expect(nameless, `${query}: controls a screen reader can't name`).toEqual([]);
      }
    });
  }
});

// ── Dialogs ──

interface Dialog {
  name: string;
  query: string;
  /** Puts focus on what opens it. */
  opener: string;
  key: string;
}

const DIALOGS: readonly Dialog[] = [
  { name: 'command palette', query: 'room=home', opener: '.outlet .button.primary', key: 'Control+k' },
  { name: "a card's menu", query: 'room=home', opener: '.outlet .card', key: 'ContextMenu' },
  { name: 'the profile button', query: 'room=home', opener: '#app > .titlebar :is([data-bar="settings"], .profile-button)', key: 'Enter' },
  { name: 'the profile switcher', query: 'room=settings', opener: '.settings-profile-switch', key: 'Enter' },
  { name: 'Reset this section', query: 'room=settings', opener: '.settings-reset .button', key: 'Enter' },
  { name: "a setting's choices", query: 'room=settings', opener: '.setting-value[aria-haspopup="menu"]', key: 'Enter' },
  { name: "a title's ⋯ menu", query: 'room=home&title=The Last Harbor', opener: '[data-focus-id="more"]', key: 'Enter' },
  { name: "an episode's menu", query: 'room=home&title=Blackwater County', opener: '.episode-row', key: 'ContextMenu' },
];

/** The layer on top: the palette, a dialog or a menu. */
const TOP_LAYER = `(() => [...document.querySelectorAll('.palette, [role="dialog"], [role="alertdialog"], [role="menu"]')].filter((el) => el.checkVisibility()).at(-1) ?? null)()`;

test.describe('dialogs keep focus and give it back', () => {
  for (const look of LOOKS) {
    test(`${look}: focus goes in, Tab stays in, Escape closes and returns focus`, async ({ page }) => {
      test.setTimeout(180_000);
      for (const dialog of DIALOGS) {
        await openApp(page, `${dialog.query}&look=${look}`);
        const opener = page.locator(dialog.opener).filter({ visible: true }).first();
        await page.keyboard.press('Shift');
        await opener.focus();
        await page.evaluate(() => ((window as unknown as { __opener: Element | null }).__opener = document.activeElement));
        await page.keyboard.press(dialog.key);
        await expect.poll(() => page.evaluate(`!!${TOP_LAYER}`), `${dialog.name} opens`).toBe(true);
        expect(await page.evaluate(`${TOP_LAYER}.contains(document.activeElement)`), `${dialog.name}: focus moves into it`).toBe(true);
        for (const key of [...Array<string>(12).fill('Tab'), ...Array<string>(12).fill('Shift+Tab')]) {
          await page.keyboard.press(key);
          expect(await page.evaluate(`${TOP_LAYER}?.contains(document.activeElement) ?? false`), `${dialog.name}: ${key} stays inside`).toBe(true);
        }
        await page.keyboard.press('Escape');
        await expect.poll(() => page.evaluate(() => document.activeElement === (window as unknown as { __opener: Element | null }).__opener), `${dialog.name}: focus is back on what opened it`).toBe(true);
      }
    });
  }

  test("an episode's menu offers its own buttons (watched, favourite, download), for a controller in Showcase", async ({ page }) => {
    await openApp(page, 'room=home&title=Blackwater County&look=afterglow');
    const row = page.locator('.episode-item:has(.episode-check:not(.on):not(.episode-remind)) .episode-row').filter({ visible: true }).first();
    const name = await row.getAttribute('data-focus-id');
    await page.keyboard.press('Shift');
    await row.focus();
    await page.keyboard.press('ContextMenu');
    const menu = page.locator('.menu[role="menu"]');
    await expect(menu.getByRole('menuitem', { name: 'Mark as watched' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /favourite/i })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /^Download/ })).toBeVisible();
    // Chosen with the keys: the episode is marked, as its check does.
    await menu.getByRole('menuitem', { name: 'Mark as watched' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(`.episode-item:has([data-focus-id="${name}"]) .episode-check`)).toHaveClass(/\bon\b/);
  });
});

// ── Home's banner ──

test("Orbit Arc's banner: Right goes on to its dots and Edit Home, Down to the row under it", async ({ page }) => {
  await openApp(page, 'room=home&look=arc');
  await page.keyboard.press('ArrowDown');
  const at = () => page.evaluate(() => (document.activeElement as HTMLElement).className);
  expect(await at()).toContain('primary');
  await page.keyboard.press('ArrowDown');
  expect(await at(), 'Down passes Edit Home in the corner').not.toContain('home-customize');
  await page.keyboard.press('ArrowUp');
  const seen: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('ArrowRight');
    seen.push(await at());
  }
  expect(seen.some((c) => c.includes('hero-dot')), 'a dot').toBe(true);
  expect(seen.at(-1), 'Edit Home at the end').toContain('home-customize');
  expect(seen.some((c) => c.includes('mood-chip')), 'never down into the mood chips').toBe(false);
});

// ── Player ──

/** Opens the player on a show in `look` with `preset`, then Enter, as a remote's OK, onto its controls. */
async function openPlayer(page: Page, look: string, preset: string): Promise<void> {
  await openApp(page, `room=home&look=${look}`);
  await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
  await page.evaluate(async (preset) => {
    const layout = (await import('/src/rooms/player/layout.ts' as string)) as typeof import('../../src/rooms/player/layout');
    layout.layoutChanged(layout.choosePreset(layout.DEFAULT_LAYOUT, preset as (typeof PRESETS)[number]));
  }, preset);
  await expect(page.locator(`.player[data-layout="${preset}"]`)).toBeVisible();
  await page.keyboard.press('Enter');
}

test.describe('every player layout', () => {
  for (const look of LOOKS) {
    test(`${look}: the arrows reach every control and leave each again`, async ({ page }) => {
      test.setTimeout(240_000);
      for (const preset of PRESETS) {
        await openPlayer(page, look, preset);
        const walked = await walk(page, 60);
        expect(walked.deadEnds, `${preset}: controls no arrow leaves`).toEqual([]);
        expect(walked.lost, `${preset}: presses that lost focus`).toEqual([]);
        const unreached = (await page.evaluate(`[...document.querySelectorAll('.player button, .player [tabindex]:not([tabindex="-1"]), .player input')]
          .filter((el) => !el.closest('[hidden], [inert], [data-nav-skip]') && !el.disabled && el.getClientRects().length && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
          .map((el) => (${NAME})(el))`)) as string[];
        expect(unreached.filter((name) => !walked.names.has(name)), `${preset}: controls the arrows never reach`).toEqual([]);
      }
    });
  }

  test("Stage's pills at 900×600: along them and back up, in every Look", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 900, height: 600 });
    for (const look of LOOKS) {
      await openPlayer(page, look, 'stage');
      const next = page.locator('.stage-pills > .layout-next-button');
      await next.focus();
      for (const label of ['Episodes', 'Switch source', 'Stream info']) {
        await page.keyboard.press('ArrowRight');
        expect(await page.evaluate(() => document.activeElement!.getAttribute('aria-label') ?? ''), `${look}: Right to ${label}`).toContain(label);
      }
      // Leaving the pills: Up, not a seek.
      await page.keyboard.press('ArrowUp');
      expect(await page.evaluate(() => !document.activeElement!.closest('.stage-pills')), `${look}: Up leaves the pills`).toBe(true);
    }
  });

  test('Tab stays in the open panel, as the arrows do', async ({ page }) => {
    await openPlayer(page, 'arc', 'stage');
    await page.keyboard.press('c');
    const panel = page.locator('.player-panel');
    await expect(panel).toBeVisible();
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press(i < 10 ? 'Tab' : 'Shift+Tab');
      expect(await panel.evaluate((el) => el.contains(document.activeElement)), `Tab ${i + 1}`).toBe(true);
    }
  });
});

// ── Controller ──

/** A standard-mapping pad whose `held` buttons are down, read by gamepad.ts's poll. */
async function plugInPad(page: Page): Promise<(held: number[]) => Promise<void>> {
  await page.evaluate(() => {
    const w = window as unknown as { __held: number[] };
    w.__held = [];
    const pad = () => ({ index: 0, id: 'test pad', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: w.__held.includes(i), touched: false, value: w.__held.includes(i) ? 1 : 0 })) });
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad()] });
    window.dispatchEvent(new Event('gamepadconnected'));
  });
  return async (held) => {
    await page.evaluate((held) => ((window as unknown as { __held: number[] }).__held = held), held);
    await page.waitForTimeout(80);
  };
}

test("a controller's Start opens the command palette, B closes it, and in the player Start plays and pauses", async ({ page }) => {
  await openApp(page, 'room=home');
  // The window must have focus for the pad to count (gamepad.ts).
  await page.bringToFront();
  const hold = await plugInPad(page);
  await hold([9]);
  await hold([]);
  await expect(page.locator('.palette')).toBeVisible();
  await hold([1]);
  await hold([]);
  await expect(page.locator('.palette')).toBeHidden();

  await page.evaluate(() => window.orbitTest.openPlayer('The Last Harbor'));
  await expect(page.locator('.player.started')).toBeVisible();
  // Start is play/pause there: it asks mpv to pause.
  const pauses = () => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'player_set_paused').length);
  const before = await pauses();
  await hold([9]);
  await hold([]);
  await expect.poll(pauses).toBe(before + 1);
  await expect(page.locator('.palette')).toHaveCount(0);
});

test('the command palette opens New episodes, as the bell does', async ({ page }) => {
  await openApp(page, 'room=home');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('New episodes');
  await page.keyboard.press('Enter');
  await expect(page.locator('.alerts-panel')).toBeVisible();
  expect(await page.locator('.alerts-panel').evaluate((el) => el.contains(document.activeElement))).toBe(true);
});
