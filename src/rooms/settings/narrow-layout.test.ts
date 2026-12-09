/**
 * Settings in a narrow window (or a large zoom) is laid out by one `@container settings-page (max-width: 820px)`
 * block. It was two, far apart, the second overriding the first's nav direction: which one won depended only on
 * where each sat in the file, so moving or editing the first silently did nothing.
 */
import { expect, it } from 'vitest';
import raw from './settings.css?raw';

// A Windows checkout has CRLF line ends; the block's end is found by its closing line.
const css = raw.replace(/\r\n/g, '\n');

it('has one narrow-window block, holding the whole narrow layout', () => {
  const blocks = css.match(/@container settings-page \(max-width: 820px\)/g) ?? [];
  expect(blocks).toHaveLength(1);
  const start = css.indexOf('@container settings-page (max-width: 820px)');
  const block = css.slice(start, css.indexOf('\n}\n', start));
  for (const selector of [
    '.settings {',
    '.settings-sidebar {',
    '.settings-sidebar-scroll {',
    '.settings-nav {',
    '.settings-nav-group {',
    '.settings-nav-heading {',
    '.settings-nav-item {',
    '.settings-nav-summary {',
    '.settings-nav-tile {',
    '.settings-sidebar .settings-show-all {',
    '.settings-pane {',
  ]) expect(block).toContain(selector);
  // The nav is a column of groups, each group a wrapping row of chips.
  expect(/\.settings-nav \{([^}]*)\}/.exec(block)?.[1]).toContain('flex-direction: column');
});
