import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TransportStatus } from './transport';

// Tests run without a DOM: just enough of an element for the transport to build and draw itself.
class FakeElement extends EventTarget {
  readonly attributes = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  readonly properties = new Map<string, string>();
  readonly style = {
    setProperty: (name: string, value: string) => void this.properties.set(name, value),
    getPropertyValue: (name: string) => this.properties.get(name) ?? '',
  };
  value = '';
  max = '';
  title = '';
  hidden = false;
  textContent = '';
  /** Whether the pointer is pressed on it (`:active`). */
  pressed = false;
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  append() {}
  replaceChildren() {}
  matches(selector: string) {
    return selector === ':active' && this.pressed;
  }
}
const page = { activeElement: null as unknown, createElement: () => new FakeElement() };

beforeAll(() => {
  vi.stubGlobal('document', page);
});
/** The last volume icon drawn (the mute button's). */
let volumeIconShown = '';
vi.mock('../../components/icons', () => ({
  icon: () => new FakeElement(),
  showIcon(_el: unknown, name: string) {
    if (name.startsWith('volume')) volumeIconShown = name;
  },
}));

const { createTransport } = await import('./transport');

function transport(status: TransportStatus) {
  return createTransport({ status: () => status, setPaused() {}, seekBy() {}, seekTo() {}, setMuted() {}, setVolume() {}, segments: () => [], timeModeChanged() {}, moments: () => [] });
}

describe('the volume slider', () => {
  const status: TransportStatus = { timePos: 0, duration: 600, paused: false, volume: 50, muted: false, cacheTime: null, speed: 1, passthrough: false };

  it('follows the volume while it has keyboard focus (← → and M change it there), saying the new level', () => {
    const t = transport(status);
    t.render();
    page.activeElement = t.volume;
    status.volume = 55;
    t.render();
    expect(t.volume.value).toBe('55');
    expect(t.volume.getAttribute('aria-valuetext')).toBe('55%');
    status.muted = true;
    t.render();
    expect(t.volume.value).toBe('0');
  });

  it('is left alone while it is being dragged, so mpv’s report of the last step doesn’t pull the thumb back', () => {
    const t = transport({ ...status, volume: 50, muted: false });
    t.render();
    page.activeElement = t.volume;
    (t.volume as unknown as FakeElement).pressed = true;
    t.volume.value = '70';
    t.render();
    expect(t.volume.value).toBe('70');
  });

  /** Drags the slider to `level`: the value moves, then the input event, as the browser does. */
  const drag = (t: ReturnType<typeof transport>, level: number) => {
    t.volume.value = String(level);
    t.volume.dispatchEvent(new Event('input'));
  };
  const fill = (t: ReturnType<typeof transport>) => t.volume.style.getPropertyValue('--fraction');

  it('fills to a dragged level and shows its icon at once, without waiting for mpv', () => {
    const now = { ...status, volume: 20, muted: false };
    const t = transport(now);
    t.render();
    page.activeElement = t.volume;
    (t.volume as unknown as FakeElement).pressed = true;
    drag(t, 80);
    expect(fill(t)).toBe('0.8');
    expect(volumeIconShown).toBe('volume');
    // mpv's report of an earlier step mid-drag doesn't pull the fill back either.
    now.volume = 40;
    t.render();
    expect(fill(t)).toBe('0.8');
  });

  it('after a drag, keeps the released level until mpv reports it, then follows mpv again', () => {
    const now = { ...status, volume: 20, muted: false };
    const t = transport(now);
    t.render();
    page.activeElement = t.volume;
    const slider = t.volume as unknown as FakeElement;
    slider.pressed = true;
    drag(t, 60);
    drag(t, 80);
    slider.pressed = false;
    // A late report of the older step.
    now.volume = 60;
    t.render();
    expect(t.volume.value).toBe('80');
    expect(fill(t)).toBe('0.8');
    // The newest step arrives: it's mpv's again from here.
    now.volume = 80;
    t.render();
    now.volume = 45;
    t.render();
    expect(t.volume.value).toBe('45');
    expect(fill(t)).toBe('0.45');
  });

  it('shows a mute pressed straight after a drag at once', () => {
    const now = { ...status, volume: 20, muted: false };
    const t = transport(now);
    t.render();
    page.activeElement = null;
    drag(t, 80);
    now.muted = true;
    t.render();
    expect(t.volume.value).toBe('0');
    expect(fill(t)).toBe('0');
    expect(volumeIconShown).toBe('volumeOff');
  });

  it('dragged up from muted, shows the level while mpv unmutes', () => {
    const now = { ...status, volume: 20, muted: true };
    const t = transport(now);
    t.render();
    page.activeElement = null;
    drag(t, 70);
    // mpv has the new volume but hasn't unmuted yet.
    now.volume = 70;
    t.render();
    expect(fill(t)).toBe('0.7');
    now.muted = false;
    t.render();
    expect(fill(t)).toBe('0.7');
  });

  it('gives up on a dragged level mpv never reports (passthrough) after about a second', () => {
    vi.useFakeTimers();
    try {
      const now = { ...status, volume: 50, muted: false };
      const t = transport(now);
      t.render();
      page.activeElement = null;
      drag(t, 90);
      t.render();
      expect(fill(t)).toBe('0.9');
      vi.advanceTimersByTime(1100);
      t.render();
      expect(t.volume.value).toBe('50');
      expect(fill(t)).toBe('0.5');
    } finally {
      vi.useRealTimers();
    }
  });
});
