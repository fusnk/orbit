/**
 * Profile PIN locks end to end: Who's watching? asks for a locked profile's PIN, a wrong one is refused (and,
 * after too many, paused, as Rust's lockout says), the right one switches, and a PIN is set, changed and removed
 * from Manage profiles. Rust's answers are scripted per test (profiles.rs decides them in the app).
 */
import { expect, test, type Page } from '@playwright/test';

const KIDS_PIN = '2468';

/**
 * Opens the app with Kids PIN-locked. `answers` scripts what Rust says to each PIN typed for Kids, in order
 * (a code it rejects with, or 'ok'); past the list, the right PIN is accepted and any other is `err.pin.wrong`.
 */
async function withLockedKids(page: Page, options: { answers?: string[]; manage?: boolean } = {}): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/tests/ui/app.html?room=home');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.evaluate(
    async ({ pin, answers, manage }) => {
      const w = window as unknown as { __pinTries: unknown[]; __TAURI_INTERNALS__: { invoke: (cmd: string, args?: unknown, options?: unknown) => Promise<unknown> } };
      w.__pinTries = [];
      const keep = (entry: unknown) => {
        w.__pinTries.push(entry);
        sessionStorage.setItem('pinTries', JSON.stringify(w.__pinTries));
      };
      const internals = w.__TAURI_INTERNALS__;
      const invoke = internals.invoke.bind(internals);
      const scripted = [...answers];
      internals.invoke = async (cmd, args, opts) => {
        if (cmd === 'profile_list') return ((await invoke(cmd, args, opts)) as { id: string }[]).map((p) => (p.id === 'kids' ? { ...p, hasPin: true } : p));
        if (cmd === 'profile_select') {
          const { id, pin: typed } = args as { id: string; pin: string | null };
          keep({ id, pin: typed });
          if (id !== 'kids') return invoke(cmd, args, opts);
          if (typed === null) throw 'err.pin.wrong';
          const next = scripted.shift();
          if (next && next !== 'ok') throw next;
          if (next === 'ok' || typed === pin) return null;
          throw 'err.pin.wrong';
        }
        // The reload after a switch is what changes profile; recorded instead, so the test can see it happen.
        if (cmd === 'player_stop') keep({ restart: true });
        return invoke(cmd, args, opts);
      };
      const { openProfileSwitcher } = (await import('/src/rooms/profiles/picker.ts' as string)) as typeof import('../../src/rooms/profiles/picker');
      void openProfileSwitcher(manage);
    },
    { pin: KIDS_PIN, answers: options.answers ?? [], manage: options.manage ?? false },
  );
  await expect(page.locator('.who.overlay .who-tile').first()).toBeVisible();
}

const tries = (page: Page) => page.evaluate(() => (window as unknown as { __pinTries: { id?: string; pin?: string | null; restart?: boolean }[] }).__pinTries);
const pinInput = (page: Page) => page.locator('.who.overlay .pin-input');
const filledDots = (page: Page) => page.locator('.who.overlay .pin-dot.filled');

test("a locked profile shows its lock, says so to screen readers, and asks for its PIN when chosen", async ({ page }) => {
  await withLockedKids(page);
  const kids = page.locator('[data-focus-id="kids"]');
  await expect(kids.locator('.who-badge-lock')).toBeVisible();
  await expect(page.locator('[data-focus-id="main"] .who-badge-lock')).toHaveCount(0);
  expect(await kids.getAttribute('aria-label')).toMatch(/PIN/i);
  await kids.click();
  await expect(pinInput(page)).toBeFocused();
  // Never shown as typed, and nothing was asked of Rust before a PIN was given.
  await expect(pinInput(page)).toHaveAttribute('type', 'password');
  expect((await tries(page)).filter((t) => t.id === 'kids')).toEqual([]);
});

test('only digits go in, each one fills a dot, and four make one try', async ({ page }) => {
  await withLockedKids(page);
  await page.locator('[data-focus-id="kids"]').click();
  await pinInput(page).pressSequentially('1a');
  await expect(pinInput(page)).toHaveValue('1');
  await expect(filledDots(page)).toHaveCount(1);
  await pinInput(page).pressSequentially('-2 3');
  await expect(pinInput(page)).toHaveValue('123');
  await expect(filledDots(page)).toHaveCount(3);
  expect((await tries(page)).length).toBe(0);
  await pinInput(page).pressSequentially('9');
  await expect.poll(async () => (await tries(page)).filter((t) => t.id === 'kids')).toEqual([{ id: 'kids', pin: '1239' }]);
});

test('a wrong PIN is refused: it says so, clears the field, and the profile stays as it was', async ({ page }) => {
  await withLockedKids(page);
  await page.locator('[data-focus-id="kids"]').click();
  await pinInput(page).pressSequentially('1111');
  await expect(page.locator('.who.overlay .pin-message')).toHaveText('That PIN isn’t right. Try again.');
  await expect(page.locator('.who.overlay .pin-dots')).toHaveClass(/shake/);
  await expect(pinInput(page)).toHaveValue('');
  await expect(filledDots(page)).toHaveCount(0);
  // Still asking, ready for another try; no restart into Kids.
  await expect(pinInput(page)).toBeVisible();
  expect((await tries(page)).some((t) => t.restart)).toBe(false);
  expect(await page.evaluate(async () => {
    const { activeProfileId } = (await import('/src/library/profiles.ts' as string)) as typeof import('../../src/library/profiles');
    return activeProfileId();
  })).toBe('main');
});

test('the right PIN switches to the profile', async ({ page }) => {
  await withLockedKids(page);
  await page.locator('[data-focus-id="kids"]').click();
  const reloaded = page.waitForEvent('load');
  await pinInput(page).pressSequentially(KIDS_PIN);
  await reloaded;
  // The PIN went to Rust once, with the profile it's for, and Orbit started over (into Kids, as Rust then answers).
  const sent = await page.evaluate(() => JSON.parse(sessionStorage.getItem('pinTries') ?? '[]') as unknown[]);
  expect(sent).toEqual([{ id: 'kids', pin: KIDS_PIN }, { restart: true }]);
});

test('too many wrong PINs pause tries, worded in seconds and then minutes', async ({ page }) => {
  await withLockedKids(page, { answers: ['err.pin.wrong', 'err.pin.locked|seconds=30', 'err.pin.locked|seconds=3600'] });
  await page.locator('[data-focus-id="kids"]').click();
  const message = page.locator('.who.overlay .pin-message');
  await pinInput(page).pressSequentially('0000');
  await expect(message).toHaveText('That PIN isn’t right. Try again.');
  await pinInput(page).pressSequentially('0001');
  await expect(message).toHaveText('Too many tries. Try again in 30 s.');
  await pinInput(page).pressSequentially(KIDS_PIN);
  // Locked out, even the right PIN is refused until the pause ends (Rust's call, said as it says it).
  await expect(message).toHaveText('Too many tries. Try again in 60 min.');
  expect((await tries(page)).some((t) => t.restart)).toBe(false);
});

test('Escape and Back leave the PIN screen for the profiles, with Kids still focused', async ({ page }) => {
  await withLockedKids(page);
  const kids = page.locator('[data-focus-id="kids"]');
  await kids.click();
  await pinInput(page).pressSequentially('12');
  await page.keyboard.press('Escape');
  await expect(pinInput(page)).toHaveCount(0);
  await expect(page.locator('[data-focus-id="kids"]')).toBeFocused();
  // The picker itself is still open: Escape in the PIN field stepped back one screen, not out of Who's watching?.
  await expect(page.locator('.who.overlay')).toBeVisible();

  await page.locator('[data-focus-id="kids"]').click();
  await page.locator('.who.overlay .who-actions .button').click();
  await expect(page.locator('[data-focus-id="kids"]')).toBeFocused();
  expect((await tries(page)).filter((t) => t.id === 'kids')).toEqual([]);
});

test('from the keyboard alone: arrows leave the PIN field for Back, and Enter there goes back', async ({ page }) => {
  await withLockedKids(page);
  await page.locator('[data-focus-id="kids"]').focus();
  await page.keyboard.press('Enter');
  await expect(pinInput(page)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  const back = page.locator('.who.overlay .who-actions .button');
  await expect(back).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-focus-id="kids"]')).toBeFocused();
});

test('a pasted PIN longer than four digits is cut to four and tried once', async ({ page }) => {
  await withLockedKids(page);
  await page.locator('[data-focus-id="kids"]').click();
  // Listening before the paste: on a fast machine the reload can finish before a later listener starts.
  const reloaded = page.waitForEvent('load');
  await pinInput(page).evaluate((input: HTMLInputElement) => {
    input.value = '24 68-99';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await reloaded;
  const sent = await page.evaluate(() => JSON.parse(sessionStorage.getItem('pinTries') ?? '[]') as unknown[]);
  expect(sent).toEqual([{ id: 'kids', pin: '2468' }, { restart: true }]);
});

test('Manage profiles: a PIN on the profile in use can be changed and removed', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/tests/ui/app.html?room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.evaluate(async () => {
    const { openProfileSwitcher } = (await import('/src/rooms/profiles/picker.ts' as string)) as typeof import('../../src/rooms/profiles/picker');
    void openProfileSwitcher(true);
  });
  await page.locator('[data-focus-id="main"]').click();
  await page.locator('.who-section .button', { hasText: 'Set a PIN' }).click();
  await page.locator('.pin-input').pressSequentially('1357');
  await page.locator('.pin-input').pressSequentially('1357');
  await expect(page.locator('[data-focus-id="main"] .who-badge-lock')).toBeVisible();

  // Back in: the button now changes it, and Remove is offered.
  await page.locator('[data-focus-id="main"]').click();
  await expect(page.locator('.who-section .button', { hasText: 'Change PIN' })).toBeVisible();
  const remove = page.locator('.who-section .button', { hasText: 'Remove PIN' });
  await expect(remove).toBeVisible();
  await remove.click();
  await expect.poll(() => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'profile_set_pin').map(([, args]) => (args as { pin: string | null }).pin))).toEqual(['1357', null]);
  // Back on the profiles, unlocked; its editor offers to set one again.
  await expect(page.locator('[data-focus-id="main"] .who-badge-lock')).toHaveCount(0);
  await page.locator('[data-focus-id="main"]').click();
  await expect(page.locator('.who-section .button', { hasText: 'Set a PIN' })).toBeVisible();
  await expect(page.locator('.who-section .button', { hasText: 'Remove PIN' })).toBeHidden();
});

test("Manage profiles: another profile's PIN can't be set or removed from here", async ({ page }) => {
  await withLockedKids(page, { manage: true });
  await page.locator('[data-focus-id="kids"]').click();
  await expect(page.locator('.who-name-field')).toBeDisabled();
  await expect(page.locator('.who-section .button', { hasText: /PIN/ })).toHaveCount(0);
});
