/**
 * A profile with a content limit (app-fixture.ts `profile=kids`): what the limit blocks, or can't rate because
 * TMDB's ratings can't be looked up, never shows.
 */
import { expect, test } from '@playwright/test';

for (const fault of ['', '&fail.tmdb_certifications=network']) {
  test(`Kids${fault ? ' with ratings unreachable' : ''}: Home shows no card the limit hid`, async ({ page }) => {
    await page.goto(`/tests/ui/app.html?profile=kids${fault}`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
    // Continue Watching holds the main profile's crime shows and R-rated films (the fixture shares its history).
    const hidden = page.locator('.outlet .card[data-parental]');
    for (const card of await hidden.all()) await expect(card).toBeHidden();
    // Every Continue Watching title is blocked: the row goes, heading and all, rather than leaving a gap.
    await expect(page.locator('.outlet .rail-heading', { hasText: 'Continue Watching' })).toBeHidden();
  });
}

// A kids profile on Movies, where the content limit hides every film the catalog sent: the page said the catalog
// was "empty right now" and to check back later, which isn't why nothing shows and won't change by waiting.
test('Kids on Movies, every film over the limit: the page says the limit hides them, not that the catalog is empty', async ({ page }) => {
  await page.goto('/tests/ui/app.html?profile=kids&room=movies');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const message = page.locator('.outlet .state-message').filter({ visible: true }).first();
  await expect(message).toContainText('content limit');
  await expect(message).not.toContainText('empty right now');
});

// "Because you watched Blackwater County" (TV-MA) headed a row on the Kids profile, over that show's picture: the
// rows' and the banner's picks start from what this profile may watch.
test("Kids: no row or banner says \"Because you watched\" a title over the limit", async ({ page }) => {
  await page.goto('/tests/ui/app.html?profile=kids');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const shown = await page.evaluate(() =>
    [...document.querySelectorAll('.outlet .rail-heading-name, .outlet .hero-eyebrow')].filter((el) => el.checkVisibility({ visibilityProperty: true })).map((el) => el.textContent!.trim()),
  );
  for (const over of ['Blackwater County', 'Neon Meridian', 'The Last Harbor']) expect(shown.join(' | '), over).not.toContain(over);
});

// Search finds people with the names of a few titles they're known for, unrated (names only): on a Kids profile they
// listed R-rated films under each person.
test('Kids: a person found by search lists no titles they are known for', async ({ page }) => {
  await page.goto('/tests/ui/app.html?profile=kids&room=search');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.keyboard.type('e');
  await expect(page.locator('.search-person').first()).toBeVisible();
  await expect(page.locator('.search-person-known')).toHaveCount(0);
  expect(await page.locator('.search-person').first().getAttribute('title')).not.toContain('·');
});
