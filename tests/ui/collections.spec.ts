/**
 * The collection editor (app-fixture.ts): its fields keep their height, and the cover preview its size.
 */
import { expect, test } from '@playwright/test';

test('a new collection’s name field is full height and its cover preview stays small', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=library');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.getByRole('button', { name: 'Collections', exact: true }).click();
  await page.getByRole('button', { name: 'New collection', exact: true }).click();
  const name = page.locator('.collection-editor input.text-field').first();
  await expect(name).toBeVisible();
  const cover = page.locator('.collection-editor input.text-field').last();
  // As tall as the cover's address field beside it (a text field's own height), not squeezed by the column.
  expect((await name.boundingBox())!.height).toBeCloseTo((await cover.boundingBox())!.height, 0);
  expect((await page.locator('.collection-cover-preview').boundingBox())!.width).toBeLessThanOrEqual(160);
});
