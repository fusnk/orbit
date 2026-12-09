/**
 * Manage profiles laid out in Chromium (app-fixture.ts): the editor's name field keeps its
 * height, its sections line up, their choices fit their pills in long languages, and a
 * focused tile shows one focus ring (the avatar's), not two.
 */
import { expect, test, type Page } from '@playwright/test';

async function manageProfiles(page: Page, query = ''): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`/tests/ui/app.html?room=settings&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  // As Settings → General → Profiles → Manage profiles opens it.
  await page.evaluate(async () => {
    const { openProfileSwitcher } = (await import('/src/rooms/profiles/picker.ts' as string)) as typeof import('../../src/rooms/profiles/picker');
    void openProfileSwitcher(true);
  });
  await expect(page.locator('.who.overlay .who-tile').first()).toBeVisible();
}

test('the name field is as tall as its line of text, adding a profile and editing one', async ({ page }) => {
  await manageProfiles(page);
  const squashed = () =>
    page.locator('.who-name-field').evaluate((field) => {
      const style = getComputedStyle(field);
      return field.getBoundingClientRect().height < parseFloat(style.lineHeight) + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    });
  await page.locator('.who-tile-add').click();
  expect(await squashed()).toBe(false);
  await page.locator('.who-actions .button.glass').click();
  await page.locator('[data-focus-id="main"]').click();
  expect(await squashed()).toBe(false);
});

test("the editor's sections are one width, so their dividers line up", async ({ page }) => {
  await manageProfiles(page);
  for (const id of ['main', 'kids']) {
    await page.locator(`[data-focus-id="${id}"]`).click();
    const widths = await page.locator('.who-section').evaluateAll((sections) => sections.map((s) => Math.round(s.getBoundingClientRect().width)));
    expect(new Set(widths).size, `${id}: ${widths.join(', ')}`).toBe(1);
    await page.locator('.who-actions .button.glass').click();
  }
});

for (const lang of ['de', 'ar']) {
  test(`content limit and addon choices fit their pills (${lang})`, async ({ page }) => {
    await manageProfiles(page, `lang=${lang}`);
    await page.locator('[data-focus-id="kids"]').click();
    const spilling = await page.locator('.who-section .segment').evaluateAll((segments) =>
      segments.filter((s) => {
        const box = s.getBoundingClientRect();
        const pill = s.parentElement!.getBoundingClientRect();
        return s.scrollHeight > s.clientHeight + 1 || box.top < pill.top || box.bottom > pill.bottom;
      }).map((s) => s.textContent),
    );
    expect(spilling).toEqual([]);
  });
}

test('a focused profile tile shows only its avatar ring', async ({ page }) => {
  await manageProfiles(page);
  await page.keyboard.press('ArrowRight');
  const tile = page.locator('.who-tile:focus-visible');
  await expect(tile).toHaveCount(1);
  expect(await tile.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');
  expect(await tile.locator('.avatar').evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none');
});

test("the current profile's focused tile shows only its avatar ring too", async ({ page }) => {
  await manageProfiles(page);
  const tile = page.locator('.who-tile[aria-current="true"]');
  await tile.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await expect(tile).toBeFocused();
  expect(await tile.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');
});

// A pad or the phone remote focuses without :focus-visible (data-input='keys'): the current profile's tile lost
// the app-wide ring and never got the avatar's, so nothing showed where focus was.
test("with a pad or phone remote, the focused current profile shows its avatar ring", async ({ page }) => {
  await manageProfiles(page);
  const tile = page.locator('.who-tile[aria-current="true"]');
  // Focused by a press (no click follows), so it isn't :focus-visible, as a pad's synthetic keys can leave it.
  const press = async (el: typeof tile) => {
    const box = (await el.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
  };
  // Off the current tile first (setup focused it from script, which shows as :focus-visible), released elsewhere.
  await press(page.locator('.who-tile:not([aria-current="true"])').first());
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await press(tile);
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await page.evaluate(() => document.documentElement.setAttribute('data-input', 'keys'));
  await expect(tile).toBeFocused();
  expect(await tile.evaluate((el) => el.matches(':focus-visible'))).toBe(false);
  expect(await tile.locator('.avatar').evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none');
});

test("on a light theme the editor's Cancel is dark text on a light button, not white on white", async ({ page }) => {
  await manageProfiles(page, 'theme=light');
  await page.locator('[data-focus-id="main"]').click();
  const cancel = page.locator('.who-actions .button.glass');
  await expect(cancel).toBeVisible();
  const colour = await cancel.evaluate((el) => getComputedStyle(el).color);
  expect(colour).not.toBe('rgb(255, 255, 255)');
});

// The character browser's TMDB pictures (title posters, character photos) that don't load leave their frames bare,
// not the browser's broken-image icon.
test("the character browser shows no broken-image icons when TMDB's pictures don't load", async ({ page }) => {
  await manageProfiles(page, 'no-art');
  await page.locator('[data-focus-id="main"]').click();
  await page.locator('.picture-preview').click();
  await page.getByRole('button', { name: 'Browse show characters' }).click();
  await expect(page.locator('.character-option').first()).toBeVisible();
  const broken = () => page.locator('.who img').evaluateAll((all) => all.filter((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth === 0).length);
  await expect.poll(broken).toBe(0);
  // Activated first: focus alone doesn't start editing a field.
  await page.locator('input.character-search, .character-search input').first().click();
  await page.keyboard.type('the');
  await page.keyboard.press('Enter');
  await expect(page.locator('.character-title').first()).toBeVisible();
  await expect.poll(broken).toBe(0);
});

test('a content-limit switch keeps focus after it saves', async ({ page }) => {
  await manageProfiles(page);
  await page.locator('[data-focus-id="kids"]').click();
  await page.locator('[data-limit="unrated"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-limit="unrated"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-limit="unrated"]')).toBeFocused();
});

test('a profile deleted with some of its data left behind leaves the grid', async ({ page }) => {
  await manageProfiles(page);
  // Rust deletes the profile, then a keychain step fails (profiles.rs `all_done`).
  await page.evaluate(() => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string, args?: unknown, options?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const invoke = internals.invoke.bind(internals);
    internals.invoke = async (cmd, args, options) => {
      const answer = await invoke(cmd, args, options);
      if (cmd === 'profile_delete') throw 'err.profile.cleanup';
      return answer;
    };
  });
  await page.locator('[data-focus-id="kids"]').click();
  const remove = page.locator('.who-section .button.danger');
  await remove.click();
  // A second look, not the second half of a double-click (lib/confirm-press.ts).
  await page.waitForTimeout(450);
  await remove.click();
  await expect(page.locator('[data-focus-id="kids"]')).toHaveCount(0);
  await expect(page.locator('[data-focus-id="main"]')).toBeVisible();
});

test("another profile's PIN-locked editor can't be renamed", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/tests/ui/app.html?room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  // Kids has a PIN, and Sam (the profile in use) can't change it without switching (profiles.rs `can_manage`).
  await page.evaluate(async () => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string, args?: unknown, options?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const invoke = internals.invoke.bind(internals);
    internals.invoke = async (cmd, args, options) => {
      const answer = await invoke(cmd, args, options);
      return cmd === 'profile_list' ? (answer as { id: string }[]).map((p) => (p.id === 'kids' ? { ...p, hasPin: true } : p)) : answer;
    };
    const { openProfileSwitcher } = (await import('/src/rooms/profiles/picker.ts' as string)) as typeof import('../../src/rooms/profiles/picker');
    void openProfileSwitcher(true);
  });
  await page.locator('[data-focus-id="kids"]').click();
  await expect(page.locator('.who-name-field')).toBeDisabled();
});

test('choosing a profile that fails to open says so', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/tests/ui/app.html?room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(async () => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string, args?: unknown, options?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const invoke = internals.invoke.bind(internals);
    // The keychain can't be read, so Rust can't tell whether the profile has a PIN.
    internals.invoke = async (cmd, args, options) => (cmd === 'profile_select' ? Promise.reject('err.keychain.locked') : invoke(cmd, args, options));
    const { openProfileSwitcher } = (await import('/src/rooms/profiles/picker.ts' as string)) as typeof import('../../src/rooms/profiles/picker');
    void openProfileSwitcher();
  });
  await page.locator('[data-focus-id="kids"]').click();
  await expect(page.locator('.who-grid-message')).not.toBeEmpty();
  await expect(page.locator('[data-focus-id="kids"]')).toBeVisible();
});

test('a new PIN is typed twice, and saved only when both match', async ({ page }) => {
  await manageProfiles(page);
  await page.locator('[data-focus-id="main"]').click();
  await page.locator('.who-section .button', { hasText: 'Set a PIN' }).click();
  const field = page.locator('.pin-input');
  await field.pressSequentially('1234');
  await expect(page.locator('.who-section .muted', { hasText: 'Type the same PIN again' })).toBeVisible();
  await page.locator('.pin-input').pressSequentially('1243');
  // A typo: back to the first step, nothing saved.
  await expect(page.locator('.pin-message', { hasText: 'don’t match' })).toBeVisible();
  await expect(page.locator('.who-section .muted', { hasText: 'Type a new 4-digit PIN' })).toBeVisible();
  await page.locator('.pin-input').pressSequentially('1234');
  await page.locator('.pin-input').pressSequentially('1234');
  // Saved: back on the grid, Sam's tile has the lock.
  await expect(page.locator('[data-focus-id="main"] .who-badge-lock')).toBeVisible();
});

// The Kids badge on a limited profile's picture is filled with the Look's accent; its text was always white, which
// light accents (Glass's sky blue, Afterglow's copper) left at about 2:1. It takes the accent's own text colour now.
test("the Kids badge's text reads on its accent in every Look", async ({ page }) => {
  test.setTimeout(90_000);
  const low: string[] = [];
  for (const look of ['arc', 'crimson', 'premiere', 'glass', 'afterglow']) {
    await manageProfiles(page, `look=${look}`);
    const ratio = await page.locator('.who.overlay .who-badge-kids').first().evaluate((el) => {
      const rgb = (c: string) => {
        const probe = document.createElement('canvas').getContext('2d')!;
        probe.fillStyle = c;
        probe.fillRect(0, 0, 1, 1);
        return [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const lum = (c: string) => {
        const [r, g, b] = rgb(c).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const s = getComputedStyle(el);
      const [a, b] = [lum(s.color), lum(s.backgroundColor)];
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    if (ratio < 3) low.push(`${look}: ${ratio.toFixed(2)}:1`);
  }
  expect(low).toEqual([]);
});

// "Who's watching?" covers the whole window (at every launch with two profiles): the title bar's minimize,
// maximize and close were under it, so the window couldn't be closed or put away from it.
for (const scrolled of [false, true]) test(`Who's watching? leaves the window's own buttons on top${scrolled ? ', scrolled' : ''}`, async ({ page }) => {
  await manageProfiles(page);
  // A short window with the screen scrolled (many profiles, the editor): the buttons stay in the corner.
  if (scrolled) {
    await page.setViewportSize({ width: 1280, height: 420 });
    await page.locator('.who').evaluate((el) => (el.scrollTop = el.scrollHeight));
  }
  const buttons = page.locator('.who .caption-button');
  await expect(buttons).toHaveCount(3);
  for (const button of await buttons.all()) {
    // Polled: the overlay slides in.
    await expect.poll(() => button.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !!top && el.contains(top) && r.top < 2 && document.documentElement.clientWidth - r.right < 140;
    }), `${await button.getAttribute('aria-label')} can be clicked, in the window corner`).toBe(true);
  }
});

// Delete takes two presses: the first arms it, the second deletes. A double-click is two presses, so it deleted the
// profile (library, history, lists, addons, settings) with no second look. The press that arms it can't also confirm.
test('double-clicking Delete profile only arms it', async ({ page }) => {
  await manageProfiles(page);
  await page.locator('.who-tile').filter({ hasText: 'Kids' }).click();
  const remove = page.locator('.who-section .button.danger');
  await remove.dblclick();
  await expect(remove).toHaveText(/Kids/);
  expect(await page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'profile_delete').length), 'nothing deleted').toBe(0);
  await page.waitForTimeout(500);
  await remove.click();
  await expect.poll(() => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'profile_delete').length), { message: 'a considered second press still deletes' }).toBe(1);
});

// Who's watching?: the PIN lock and the content limit ("Kids") sat on the corners of the picture's square, so on the
// round picture they hung half off its edge, and on the profile in use the lock cut through its ring. Each badge
// now sits inside the circle.
for (const look of ['arc', 'glass']) {
  for (const lang of ['en', 'ar']) {
    test(`${look} ${lang}: Who's watching? keeps the lock and the limit inside each round picture`, async ({ page }) => {
      await page.goto(`/tests/ui/app.html?room=home&look=${look}&lang=${lang}`);
      await page.waitForFunction(() => 'orbitTest' in window);
      expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
      await page.evaluate(() => {
        const profiles = window.orbitTest.data.profiles as { hasPin: boolean }[];
        for (const profile of profiles) profile.hasPin = true;
      });
      // Orbit Arc's bar (Glass's too, in clear glass) has no avatar button of its own: Switch profile is in Quick
      // settings, from its profile chip.
      if (look === 'arc' || look === 'glass') {
        await page.locator('[data-bar="settings"]').click();
        await page.locator('.quick-panel .quick-link').first().click(); // Switch profile: the panel's first link
      } else await page.locator('.profile-button').filter({ visible: true }).first().click();
      await expect(page.locator('.who-badge').first()).toBeVisible();
      const outside = await page.locator('.who-avatar').evaluateAll((avatars) =>
        avatars.flatMap((avatar) => {
          const picture = avatar.querySelector('.avatar')!.getBoundingClientRect();
          const r = picture.width / 2;
          const cx = picture.left + r;
          const cy = picture.top + r;
          return [...avatar.querySelectorAll('.who-badge')].flatMap((badge) => {
            const b = badge.getBoundingClientRect();
            // The badge is a pill: its two round ends, each a circle of half its height.
            const end = b.height / 2;
            const far = Math.max(...[b.left + end, b.right - end].map((x) => Math.hypot(x - cx, b.top + end - cy) + end));
            return far > r + 0.5 ? [`${badge.className} reaches ${Math.round(far - r)}px past the picture`] : [];
          });
        }),
      );
      expect(outside).toEqual([]);
    });
  }
}
