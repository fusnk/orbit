import { describe, expect, it, vi } from 'vitest';
import { describeFrame, installStallLog } from './stall-log';

describe('describeFrame', () => {
  it('says how long the frame took and where the time went, longest script first', () => {
    const line = describeFrame({
      startTime: 1000,
      duration: 640,
      styleAndLayoutStart: 1400,
      renderStart: 1380,
      scripts: [
        { invoker: 'BUTTON.onclick', sourceURL: 'http://tauri.localhost/assets/index-abc.js?v=1', sourceFunctionName: 'select', duration: 90 },
        { invoker: 'MutationObserver', sourceURL: 'http://tauri.localhost/assets/index-abc.js', sourceFunctionName: 'apply', duration: 300 },
      ],
    });
    // Not "select@index-abc.js": the log file takes that for an email address and writes <email>.
    expect(line).toBe('640 ms frame (style+layout 240 ms; render 260 ms; MutationObserver apply in index-abc.js 300 ms; BUTTON.onclick select in index-abc.js 90 ms)');
  });

  it('names a nameless script and keeps to the three longest', () => {
    const scripts = [10, 20, 30, 40].map((duration) => ({ sourceURL: '', sourceFunctionName: '', duration }));
    expect(describeFrame({ startTime: 0, duration: 300, scripts })).toBe('300 ms frame (script (anonymous) in page 40 ms; script (anonymous) in page 30 ms; script (anonymous) in page 20 ms)');
  });
});

describe('installStallLog', () => {
  function run(mac: boolean, gap: number): string[] {
    const listeners: Record<string, () => void> = {};
    let pending: ((time: number) => void) | null = null;
    const timers: (() => void)[] = [];
    vi.stubGlobal('window', { addEventListener: (type: string, fn: () => void) => (listeners[type] = fn), removeEventListener: () => {}, setTimeout: (fn: () => void) => timers.push(fn) });
    vi.stubGlobal('document', { hidden: false, querySelector: () => null, documentElement: { dataset: {} } });
    vi.stubGlobal('PerformanceObserver', { supportedEntryTypes: [] });
    vi.stubGlobal('requestAnimationFrame', (fn: (time: number) => void) => ((pending = fn), 1));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    let clock = 0;
    const notes: string[] = [];
    installStallLog((m) => notes.push(m), () => clock, mac);
    listeners.keydown!();
    pending!(100);
    clock = gap; // the next frame comes `gap` ms later, still inside the watch after the key
    listeners.keydown!();
    pending!(100 + gap);
    timers.forEach((fn) => fn());
    vi.unstubAllGlobals();
    return notes;
  }

  it('notes a gap in frames as a stall', () => {
    expect(run(false, 600)).toHaveLength(1);
    expect(run(true, 600)).toHaveLength(1);
  });

  it('on a Mac, takes a gap of many seconds for the window having been hidden', () => {
    expect(run(true, 38_600)).toEqual([]);
    expect(run(false, 38_600)).toHaveLength(1);
  });
});
