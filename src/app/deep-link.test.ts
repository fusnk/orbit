import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => ({ kind: 'addon', url: 'https://a.example/manifest.json' })) }));
/** What Rust's "deep-link" event calls: a link arriving while Orbit runs. */
let arrive: () => void = () => {};
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (_name: string, handler: () => void) => {
    arrive = handler;
    return () => {};
  }),
}));
vi.mock('../components/toast', () => ({ toast: vi.fn() }));
vi.mock('../i18n', () => ({ t: (key: string) => key }));
vi.mock('../rooms/addons/install', () => ({ ADDON_LINK: 'orbit:addon-link' }));
vi.mock('./errors', () => ({ reportError: vi.fn() }));

import { invoke } from '@tauri-apps/api/core';
import { startDeepLinks } from './deep-link';
import { setSetupOpen } from './onboarding/gate';
import { setPlayerOpen } from './player-gate';
import { toast } from '../components/toast';

// One story in order: each test picks up the link state (Rust's waiting link, setup, the player) the one before left.
describe('install links', { shuffle: false }, () => {
  it("open the Addons page at its root, where the review is, even if a title page was left open on it", async () => {
    const panel = new EventTarget();
    const received: unknown[] = [];
    panel.addEventListener('orbit:addon-link', (event) => received.push((event as CustomEvent).detail));
    vi.stubGlobal('document', { querySelector: () => panel });
    const go = vi.fn();

    startDeepLinks(go);
    // The first test here loads the module's lazy imports, which can take over a second on a busy CI runner.
    await vi.waitFor(() => expect(received).toEqual(['https://a.example/manifest.json']), { timeout: 10_000 });
    expect(go).toHaveBeenCalledWith('addons', { root: true });
    vi.unstubAllGlobals();
  });

  it('wait while first-run setup is open, and open once it ends', async () => {
    const panel = new EventTarget();
    const received: unknown[] = [];
    panel.addEventListener('orbit:addon-link', (event) => received.push((event as CustomEvent).detail));
    vi.stubGlobal('document', { querySelector: () => panel });
    vi.mocked(invoke).mockClear();
    const go = vi.fn();

    setSetupOpen(true);
    startDeepLinks(go);
    await new Promise((resolve) => setTimeout(resolve, 10));
    // Not even taken from Rust: it waits there (through setup's reload for a new language) until setup is done.
    expect(invoke).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();

    setSetupOpen(false);
    await vi.waitFor(() => expect(received).toEqual(['https://a.example/manifest.json']));
    expect(go).toHaveBeenCalledWith('addons', { root: true });
    vi.unstubAllGlobals();
  });

  it('wait while a video plays, say so, and open once the player closes', async () => {
    const panel = new EventTarget();
    const received: unknown[] = [];
    panel.addEventListener('orbit:addon-link', (event) => received.push((event as CustomEvent).detail));
    vi.stubGlobal('document', { querySelector: () => panel });
    vi.mocked(invoke).mockClear();
    vi.mocked(toast).mockClear();
    // Taken once: Rust hands a link over a single time.
    vi.mocked(invoke).mockResolvedValueOnce({ kind: 'addon', url: 'https://a.example/manifest.json' }).mockResolvedValue(null);
    const go = vi.fn();

    setPlayerOpen(true);
    startDeepLinks(go);
    await new Promise((resolve) => setTimeout(resolve, 10));
    // The look at startup knows of no link: nothing to announce.
    expect(toast).not.toHaveBeenCalled();
    arrive();
    // The video plays on; the link stays in Rust until the player closes.
    expect(invoke).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith('deeplink.after-video');

    setPlayerOpen(false);
    await vi.waitFor(() => expect(received).toEqual(['https://a.example/manifest.json']));
    expect(go).toHaveBeenCalledWith('addons', { root: true });
    vi.unstubAllGlobals();
  });

  it('say nothing when first-run setup ends during a video and no link came', async () => {
    vi.stubGlobal('document', { querySelector: () => new EventTarget() });
    vi.mocked(invoke).mockResolvedValue(null);
    vi.mocked(toast).mockClear();

    setSetupOpen(true);
    setPlayerOpen(true);
    startDeepLinks(vi.fn());
    await new Promise((resolve) => setTimeout(resolve, 10));
    setSetupOpen(false);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(toast).not.toHaveBeenCalled();
    setPlayerOpen(false);
    vi.unstubAllGlobals();
  });
});
