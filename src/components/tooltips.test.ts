import { describe, expect, it } from 'vitest';
import { tipPlace } from './tooltips';

const view = { width: 1920, height: 1080 };
const tip = { width: 120, height: 28 };

describe('tipPlace', () => {
  it('sits centred above a control in the page', () => {
    expect(tipPlace({ left: 500, top: 600, width: 40, height: 40 }, tip, view)).toEqual({ left: 460, top: 564 });
  });

  it('goes under a control near the top of the window (the bar), not off its top', () => {
    expect(tipPlace({ left: 500, top: 12, width: 40, height: 40 }, tip, view)).toEqual({ left: 460, top: 60 });
  });

  it('stays on screen at either edge', () => {
    expect(tipPlace({ left: 0, top: 600, width: 20, height: 20 }, tip, view).left).toBe(8);
    expect(tipPlace({ left: 1910, top: 600, width: 10, height: 20 }, tip, view).left).toBe(1920 - 120 - 8);
  });
});

describe('tipPlace beside a side menu', () => {
  const view = { width: 900, height: 600 };
  const item = { left: 20, top: 390, width: 176, height: 42 };
  const tip = { width: 84, height: 28 };
  it('sits level with the item, past its end, not over the item above', () => {
    const at = tipPlace(item, tip, view, 'ltr');
    expect(at.left).toBe(20 + 176 + 8);
    expect(at.top).toBe(390 + 7);
  });
  it('right to left, past its start', () => {
    const at = tipPlace({ ...item, left: 704 }, tip, view, 'rtl');
    expect(at.left).toBe(704 - 84 - 8);
  });
});
