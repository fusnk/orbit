/**
 * Settings fixes from the 12-09 release review (fixes/settings.md): keyboard focus kept after
 * saving or signing in, Stremio's browser sign-in started again, the AI subtitles model list.
 */
import { expect, test, type Page } from '@playwright/test';

async function openSettings(page: Page, query: string, category: string): Promise<void> {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/tests/ui/app.html?room=settings&set.settings.show-all=true&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator(`.settings-nav-item[data-category="${category}"]`).click();
}

const asked = (page: Page, command: string): Promise<number> => page.evaluate((command) => window.orbitTest.calls.filter(([cmd]) => cmd === command).length, command);

test('Sign in with Stremio starts again after the browser tab was closed', async ({ page }) => {
  await openSettings(page, '', 'accounts');
  const browser = page.locator('.stremio-section').getByRole('button', { name: 'Sign in with Stremio' });
  await browser.click();
  await expect.poll(() => asked(page, 'stremio_browser_login')).toBe(1);
  // The tab was closed: nothing comes back from it until Rust gives up five minutes later.
  await browser.click();
  await expect.poll(() => asked(page, 'stremio_browser_login')).toBe(2);
});

async function aiSubtitles(page: Page, provider: string): Promise<void> {
  await openSettings(page, `set.subtitles.ai-translate=true&set.subtitles.ai={"provider":"${provider}"}`, 'subtitles');
}

/** Opens "Choose a model" and closes it again. */
async function chooseModel(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Choose a model' }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
}

test("AI subtitles: Choose a model asks the new server for its models, not the old one's", async ({ page }) => {
  await aiSubtitles(page, 'local');
  await chooseModel(page);
  expect(await asked(page, 'subtrans_models')).toBe(1);
  // Listed once, the models aren't asked for again while nothing changed.
  await chooseModel(page);
  expect(await asked(page, 'subtrans_models')).toBe(1);
  const server = page.getByRole('textbox', { name: 'Server address' });
  // Fields are read-only until chosen (a remote's OK starts typing).
  await server.click();
  await server.fill('http://127.0.0.1:11434/v1');
  await server.press('Enter');
  await chooseModel(page);
  expect(await asked(page, 'subtrans_models')).toBe(2);
});

test('AI subtitles: Choose a model asks again after the key was changed', async ({ page }) => {
  await aiSubtitles(page, 'openai');
  await chooseModel(page);
  expect(await asked(page, 'subtrans_models')).toBe(1);
  const key = page.getByRole('textbox', { name: 'API key' });
  await key.click();
  await key.fill('sk-test-0123456789abcdef');
  await key.press('Enter');
  await expect(page.getByRole('button', { name: 'Remove' })).toBeVisible();
  await chooseModel(page);
  expect(await asked(page, 'subtrans_models')).toBe(2);
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('textbox', { name: 'API key' })).toBeVisible();
  await chooseModel(page);
  expect(await asked(page, 'subtrans_models')).toBe(3);
});

/** Types `text` into `field` as a keyboard user does: choose it (it's read-only until then), type, Enter. */
async function typeAndEnter(field: import('@playwright/test').Locator, text: string): Promise<void> {
  await field.press('Enter');
  await field.fill(text);
  await field.press('Enter');
}

test('TMDB: a token saved by keyboard leaves focus on Remove', async ({ page }) => {
  await openSettings(page, 'no-tmdb', 'accounts');
  const tmdb = page.locator('.tmdb-row');
  await typeAndEnter(tmdb.getByRole('textbox', { name: 'TMDB API Read Access Token' }), 'eyJhbGciOiJIUzI1NiJ9.test');
  await expect(tmdb.getByRole('button', { name: 'Remove' })).toBeFocused();
});

test('TMDB: Save pressed from the keyboard leaves focus on Remove', async ({ page }) => {
  await openSettings(page, 'no-tmdb', 'accounts');
  const tmdb = page.locator('.tmdb-row');
  const field = tmdb.getByRole('textbox', { name: 'TMDB API Read Access Token' });
  await field.press('Enter');
  await field.fill('eyJhbGciOiJIUzI1NiJ9.test');
  await tmdb.getByRole('button', { name: 'Save' }).focus();
  await page.keyboard.press('Enter');
  await expect(tmdb.getByRole('button', { name: 'Remove' })).toBeFocused();
});

test('RPDB: a key saved by keyboard leaves focus on Remove', async ({ page }) => {
  await openSettings(page, 'set.appearance={"posterProvider":"rpdb"}', 'appearance');
  const rpdb = page.locator('.rpdb-key-row');
  await typeAndEnter(rpdb.getByRole('textbox', { name: 'RPDB key' }), 't0-free-rpdb');
  await expect(rpdb.getByRole('button', { name: 'Remove' })).toBeFocused();
});

test('Jellyfin: signing in by keyboard leaves focus on Disconnect', async ({ page }) => {
  await openSettings(page, '', 'accounts');
  const jellyfin = page.locator('.jellyfin-section');
  for (const [name, value] of [['Server address', 'http://192.168.1.20:8096'], ['Username', 'Sam']] as const) {
    const field = jellyfin.getByRole('textbox', { name });
    await field.press('Enter');
    await field.fill(value);
  }
  await typeAndEnter(jellyfin.getByRole('textbox', { name: 'Password' }), 'secret');
  await expect(jellyfin.getByRole('button', { name: 'Disconnect' })).toBeFocused();
});

test('TMDB: Remove pressed from the keyboard leaves focus on the token field', async ({ page }) => {
  await openSettings(page, '', 'accounts');
  const tmdb = page.locator('.tmdb-row');
  await tmdb.getByRole('button', { name: 'Remove' }).focus();
  await page.keyboard.press('Enter');
  await expect(tmdb.getByRole('textbox', { name: 'TMDB API Read Access Token' })).toBeFocused();
});

test('RPDB: Remove pressed from the keyboard leaves focus on the key field', async ({ page }) => {
  await openSettings(page, 'set.appearance={"posterProvider":"rpdb"}', 'appearance');
  const rpdb = page.locator('.rpdb-key-row');
  await typeAndEnter(rpdb.getByRole('textbox', { name: 'RPDB key' }), 't0-free-rpdb');
  await expect(rpdb.getByRole('button', { name: 'Remove' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(rpdb.getByRole('textbox', { name: 'RPDB key' })).toBeFocused();
});

const BADGE_PACK = JSON.stringify({ from: 'test-pack.json', json: JSON.stringify({ name: 'Test pack', badges: { '4k': 'https://badges.example/4k.png' } }) });

test('Badge pack: Use pressed from the keyboard keeps focus on Use', async ({ page }) => {
  // Half a second to answer, as a real address takes: long enough for the page to drop a disabled button's focus.
  await openSettings(page, 'fail.badge_pack_fetch=slow:500', 'appearance');
  const controls = page.locator('.badge-pack-controls');
  const address = controls.getByRole('textbox', { name: 'Badge pack address' });
  await address.press('Enter');
  await address.fill('https://badges.example/pack.json');
  const use = controls.getByRole('button', { name: 'Use', exact: true });
  await use.focus();
  await page.keyboard.press('Enter');
  // Then the fixture can't reach the address: the pack isn't used, and says why.
  await expect(controls.locator('.badge-pack-status.error')).not.toBeEmpty();
  await expect(use).toBeFocused();
});

test('Badge pack: Remove pressed from the keyboard leaves focus on the address field', async ({ page }) => {
  await openSettings(page, `set.appearance.badge-pack=${encodeURIComponent(BADGE_PACK)}`, 'appearance');
  const controls = page.locator('.badge-pack-controls');
  const remove = controls.getByRole('button', { name: 'Remove' });
  await remove.focus();
  await page.keyboard.press('Enter');
  await expect(remove).toBeHidden();
  await expect(controls.getByRole('textbox', { name: 'Badge pack address' })).toBeFocused();
});

test('AI subtitles: Test connection pressed from the keyboard keeps focus on it', async ({ page }) => {
  // Half a second to answer, as a real service takes: long enough for the page to drop a disabled button's focus.
  await openSettings(page, 'set.subtitles.ai-translate=true&set.subtitles.ai={"provider":"local"}&fail.subtrans_models=slow:500', 'subtitles');
  const test = page.getByRole('button', { name: 'Test connection' });
  await test.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Connected. Models available: 2')).toBeVisible();
  await expect(test).toBeFocused();
});

test('AI subtitles: a key saved by keyboard leaves focus on Remove', async ({ page }) => {
  await aiSubtitles(page, 'openai');
  await typeAndEnter(page.getByRole('textbox', { name: 'API key' }), 'sk-test-0123456789abcdef');
  await expect(page.getByRole('button', { name: 'Remove' })).toBeFocused();
});

test('AI subtitles: Save pressed from the keyboard keeps focus on it when the key is turned down', async ({ page }) => {
  await openSettings(page, 'set.subtitles.ai-translate=true&set.subtitles.ai={"provider":"openai"}&fail.subtrans_set_key=slow-error:500', 'subtitles');
  const key = page.getByRole('textbox', { name: 'API key' });
  await key.press('Enter');
  await key.fill('sk-test-0123456789abcdef');
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await save.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Something went wrong. Try again in a moment.')).toBeVisible();
  await expect(save).toBeFocused();
});

/** Presses `target` with the mouse; true when it stayed under the pointer until the release. */
async function pressStaysPut(page: Page, target: import('@playwright/test').Locator): Promise<boolean> {
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const moved = Math.abs((await target.boundingBox())!.y - box.y);
  await page.mouse.up();
  return moved < 1;
}

// The row in use shows its whole hint; it closed as a press elsewhere took the focus, so the rows under it moved up
// before the release and the click missed.
test('a button under the row in use stays put while pressed, and the click reaches it', async ({ page }) => {
  await aiSubtitles(page, 'openai');
  await page.getByRole('textbox', { name: 'API key' }).focus();
  expect(await pressStaysPut(page, page.getByRole('button', { name: 'Choose a model' })), 'Choose a model stays under the pointer').toBe(true);
  await expect(page.getByRole('menu')).toBeVisible();
});

test('a button in the row in use stays put while pressed', async ({ page }) => {
  await aiSubtitles(page, 'openai');
  const key = page.getByRole('textbox', { name: 'API key' });
  await key.press('Enter');
  await key.fill('sk-test-0123456789abcdef');
  expect(await pressStaysPut(page, page.getByRole('button', { name: 'Save', exact: true })), 'Save stays under the pointer').toBe(true);
  await expect(page.getByRole('button', { name: 'Remove' })).toBeVisible();
});

/** The transform `target` settles on under the pointer. */
async function liftUnderPointer(target: import('@playwright/test').Locator): Promise<string> {
  await target.hover();
  return target.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
    return getComputedStyle(el).transform;
  });
}

/** Manage profiles → the main profile's editor, its pictures, then the characters: the transform of each kind of tile under the pointer. */
async function profileTileLifts(page: Page, motion: string): Promise<Record<string, string>> {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`/tests/ui/app.html?room=settings&set.appearance={"motion":"${motion}"}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.evaluate(async () => {
    const { openProfileSwitcher } = (await import('/src/rooms/profiles/picker.ts' as string)) as typeof import('../../src/rooms/profiles/picker');
    void openProfileSwitcher(true);
  });
  await page.locator('[data-focus-id="main"]').click();
  const lifts: Record<string, string> = {};
  lifts.preview = await liftUnderPointer(page.locator('.picture-preview'));
  await page.locator('.picture-preview').click();
  lifts.picture = await liftUnderPointer(page.locator('.picture-tile').first());
  await page.getByRole('button', { name: 'Browse show characters' }).click();
  lifts.character = await liftUnderPointer(page.locator('.character-option').first());
  return lifts;
}

test('Profiles: picture and character tiles stay still with Motion set to Reduce in Orbit', async ({ page }) => {
  expect(await profileTileLifts(page, 'reduce')).toEqual({ preview: 'none', picture: 'none', character: 'none' });
});

test('Profiles: picture and character tiles lift with Motion set to Full, even when the system asks for less', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const lifts = await profileTileLifts(page, 'full');
  for (const [tile, lift] of Object.entries(lifts)) expect(lift, tile).not.toBe('none');
});

test('Profiles: picture and character tiles stay still with Motion on System when the system asks for less', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await profileTileLifts(page, 'system')).toEqual({ preview: 'none', picture: 'none', character: 'none' });
});

test('Phone remote: when turning it off fails, the switch stays on with the remote', async ({ page }) => {
  await openSettings(page, 'fail.remote_stop=error', 'general');
  const remote = page.locator('.remote-section');
  const toggle = remote.getByRole('switch', { name: 'Phone remote' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(remote.locator('.remote-body').first()).toBeVisible();
  await toggle.click();
  await expect.poll(() => asked(page, 'remote_stop')).toBe(1);
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(remote.locator('.remote-body').first()).toBeVisible();
});

test('Discord: when turning "Hide on profiles with a content limit" on fails to save, the switch goes back off', async ({ page }) => {
  await openSettings(page, 'set.integrations.discord=true&set.integrations.discord-options={"hideOnLimited":false}&fail.settings_set:discord-options=error', 'accounts');
  const hide = page.getByRole('switch', { name: 'Hide on profiles with a content limit' });
  await expect(hide).toHaveAttribute('aria-checked', 'false');
  await hide.click();
  const saves = () => page.evaluate(() => window.orbitTest.calls.filter(([cmd, args]) => cmd === 'settings_set' && (args as { key: string }).key === 'integrations.discord-options').length);
  await expect.poll(saves).toBe(1);
  await expect(page.getByRole('switch', { name: 'Hide on profiles with a content limit' })).toHaveAttribute('aria-checked', 'false');
});

test('Stremio: Sign out pressed from the keyboard leaves focus on Sign in with Stremio', async ({ page }) => {
  await openSettings(page, 'signed-in', 'accounts');
  const stremio = page.locator('.stremio-section');
  await stremio.getByRole('button', { name: 'Sign out' }).focus();
  await page.keyboard.press('Enter');
  await expect(stremio.getByRole('button', { name: 'Sign in with Stremio' })).toBeFocused();
});

test('AI subtitles: Remove pressed from the keyboard leaves focus on the key field', async ({ page }) => {
  await aiSubtitles(page, 'openai');
  await typeAndEnter(page.getByRole('textbox', { name: 'API key' }), 'sk-test-0123456789abcdef');
  await expect(page.getByRole('button', { name: 'Remove' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'API key' })).toBeFocused();
});

test('Shortcuts: cancelling a taken key chosen with + puts focus back on +', async ({ page }) => {
  await openSettings(page, '', 'shortcuts');
  const add = page.getByRole('button', { name: 'Add a key for Settings' });
  for (const answer of ['Cancel', 'Escape']) {
    await add.focus();
    await page.keyboard.press('Enter');
    // "/" is Search's.
    await page.keyboard.press('/');
    const cancel = page.locator('.shortcut-conflict').getByRole('button', { name: 'Cancel' });
    await expect(cancel).toBeVisible();
    if (answer === 'Cancel') await cancel.click();
    else await page.keyboard.press('Escape');
    await expect(page.locator('.shortcut-conflict')).toHaveCount(0);
    await expect(add, answer).toBeFocused();
  }
});

test('Subtitle languages: Up that brings a language to the top hands focus to its Down, not to Add', async ({ page }) => {
  await openSettings(page, 'set.player.subtitle-language=["en","fr","de"]', 'subtitles');
  const list = page.locator('.language-list');
  await list.locator('[data-focus-id="fr:up"]').focus();
  await page.keyboard.press('Enter');
  await expect(list.locator('.language-list-name').first()).toContainText('French');
  await expect(list.locator('[data-focus-id="fr:down"]')).toBeFocused();
  // And Down to the bottom hands it to that language's Up.
  await list.locator('[data-focus-id="en:down"]').focus();
  await page.keyboard.press('Enter');
  await expect(list.locator('.language-list-name').last()).toContainText('English');
  await expect(list.locator('[data-focus-id="en:up"]')).toBeFocused();
});
