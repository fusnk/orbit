/**
 * A badge pack (Settings → Appearance, lib/badge-pack.ts): its pictures stand in for Orbit's badge words on a
 * title page and in the source list, and a badge the pack doesn't have keeps the words. The fixture's art_fetch
 * hands over a small PNG for any picture (app-fixture.ts).
 */
import { expect, test, type Page } from '@playwright/test';

const PACK = {
  from: 'test-pack.json',
  json: JSON.stringify({ name: 'Test pack', badges: { '4k': 'https://badges.example/4k.png', hdr10: 'https://badges.example/hdr10.png', hevc: 'https://badges.example/hevc.png' } }),
};

async function openTitle(page: Page, query = ''): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/tests/ui/app.html?title=${encodeURIComponent('The Last Harbor')}&set.playback.play="choose"${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.evaluate(() => window.orbitTest.settled());
}

const withPack = `&set.appearance.badge-pack=${encodeURIComponent(JSON.stringify(PACK))}`;

test.describe.configure({ timeout: 90_000 });

test('a title page shows the pack’s pictures for its quality, and the words for a badge the pack lacks', async ({ page }) => {
  await openTitle(page, withPack);
  const badges = page.locator('.outlet .quality-badges').filter({ visible: true }).first();
  await expect(badges.locator('img.pack-badge[alt="4K"]')).toBeVisible();
  await expect(badges.locator('img.pack-badge[alt="HDR10"]')).toBeVisible();
  // The pack has no Atmos: Orbit's own word.
  await expect(badges.locator('span.quality-badge', { hasText: 'Atmos' })).toBeVisible();
  // As tall as the line's words, not the picture's own size.
  const height = await badges.locator('img.pack-badge').first().evaluate((img) => img.getBoundingClientRect().height);
  expect(height).toBeGreaterThan(12);
  expect(height).toBeLessThan(26);
});

test('the source list shows them in place of a source’s words, keeping the words the pack lacks', async ({ page }) => {
  await openTitle(page, withPack);
  await page.locator('.outlet [data-focus-id="play"]').filter({ visible: true }).first().click();
  await expect(page.locator('.picker .provider.pending')).toHaveCount(0);
  const row = page.locator('.picker .source-main', { has: page.locator('.res-big', { hasText: '4K' }) }).first();
  const spec = row.locator('.source-spec');
  await expect(spec.locator('img[alt="HDR10"]')).toBeVisible();
  await expect(spec.locator('img[alt="HEVC"]')).toBeVisible();
  await expect(spec.locator('span', { hasText: 'Atmos' })).toBeVisible();
  // Not said twice: no words for what's pictured, no HDR tag, and the resolution stays the tile's.
  await expect(spec).not.toContainText('HDR10');
  await expect(row.locator('.hdr-badge')).toHaveCount(0);
  await expect(row.locator('img[alt="4K"]')).toHaveCount(0);
});

test('removing the pack puts the words back on a title page already open', async ({ page }) => {
  await openTitle(page, withPack);
  const badges = page.locator('.outlet .quality-badges').filter({ visible: true }).first();
  await expect(badges.locator('img.pack-badge')).toHaveCount(2);
  // The app's own copy of the module (Vite may load it with a version query).
  await page.evaluate(async () => {
    const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/lib/badge-pack.ts'))!;
    await ((await import(url)) as typeof import('../../src/lib/badge-pack')).clearBadgePack();
  });
  await expect(badges.locator('img.pack-badge')).toHaveCount(0);
  await expect(badges.locator('span.quality-badge', { hasText: '4K' })).toBeVisible();
});

test('without a pack, the badges are Orbit’s words', async ({ page }) => {
  await openTitle(page);
  await expect(page.locator('.outlet .quality-badges').filter({ visible: true }).first().locator('span.quality-badge').first()).toBeVisible();
  await expect(page.locator('.outlet img.pack-badge')).toHaveCount(0);
});
