// @vitest-environment node
/**
 * The built app's stylesheet order (vite.config.ts): the base styles must load before the pages' own,
 * as in `vite dev` and the layout tests. When they loaded last, a generic rule like `.button.icon-only`
 * beat a page's rule of the same weight, so the app looked different from what the tests checked.
 */
import { build, type Rolldown } from 'vite';
import { beforeAll, expect, test } from 'vitest';

const files = new Map<string, string>();

beforeAll(async () => {
  const result = await build({ logLevel: 'silent', build: { write: false } });
  for (const output of [result].flat() as Rolldown.RolldownOutput[]) {
    for (const file of output.output) if (file.type === 'asset') files.set(file.fileName, String(file.source));
  }
}, 120_000);

const sheets = () => [...(files.get('index.html') ?? '').matchAll(/<link rel="stylesheet"[^>]*href="\/(assets\/[^"]+)"/g)].map((m) => m[1] ?? '');
const css = (file: string) => files.get(file) ?? '';

test('the sheet holding styles.css is linked before every other', () => {
  const linked = sheets();
  expect(linked.length).toBeGreaterThan(1);
  expect([...files.keys()].filter((f) => f.endsWith('.css')).sort()).toEqual([...linked].sort());
  expect(linked.findIndex((f) => css(f).includes('.button.icon-only{'))).toBe(0);
});

test('a page rule that ties with a generic one comes after it', () => {
  const all = sheets().map(css).join('\n');
  // detail.css's ⤢ size against styles.css's icon-only width; showcase.css's Play against .button.large.
  expect(all.indexOf('.button.icon-only{')).toBeLessThan(all.indexOf('.art-view-button{'));
  expect(all.indexOf('.button.large{')).toBeLessThan(all.indexOf('.button.sc-play{'));
});
