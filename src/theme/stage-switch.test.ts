import { beforeEach, describe, expect, it, vi } from 'vitest';

// Just enough of the settings store to run the switch against.
const saved = new Map<string, unknown>();
const writes: string[] = [];
let failReads = false;
vi.mock('../lib/ipc', () => ({
  settings: {
    get: async (key: string) => {
      if (failReads) throw new Error('no settings');
      return saved.get(key) ?? null;
    },
    set: async (key: string, value: unknown) => {
      writes.push(key);
      saved.set(key, value);
    },
  },
}));

const { choosePreset, DEFAULT_LAYOUT, PLAYER_LAYOUT_KEY } = await import('../rooms/player/layout');
type PlayerLayout = typeof DEFAULT_LAYOUT;
const { LOOKS, matchesLook } = await import('./looks');
type LookState = Parameters<typeof matchesLook>[1];
const { OLD_PLAYERS, STAGE_SWITCH_KEY, stageFromPicked, stagePlayerFor, switchToStage } = await import('./stage-switch');

/** A Look's settings as applyLook left them before Stage, with `player` its old player. */
function before(id: string, player?: Partial<PlayerLayout>): LookState {
  const look = LOOKS.find((look) => look.id === id)!;
  const old = OLD_PLAYERS[look.id];
  return {
    theme: look.theme,
    accent: 'theme',
    appearance: look.appearance,
    fonts: look.fonts ?? 'inter',
    nav: look.nav,
    player: { ...choosePreset(DEFAULT_LAYOUT, old.preset), ...old, ...player },
  };
}
const ticked = (state: LookState) => LOOKS.filter((look) => matchesLook(look, state)).map((look) => look.id);
const frame = (state: LookState) => {
  // Everything but the player's own layout: what the Look frame keeps.
  const { player, ...rest } = state;
  void player;
  return () => rest;
};

beforeEach(() => {
  saved.clear();
  writes.length = 0;
  failReads = false;
});

describe('the switch to the Stage player', () => {
  it("moves each Look's old built-in player to Stage, and the picker ticks that Look again", () => {
    for (const look of LOOKS) {
      const state = before(look.id);
      // The bug: after the update nothing matched the old player, so no Look was ticked.
      expect(ticked(state), look.id).toEqual([]);
      const next = stagePlayerFor(state);
      expect(next, look.id).toEqual(choosePreset(DEFAULT_LAYOUT, 'stage'));
      expect(ticked({ ...state, player: next! }), look.id).toEqual([look.id]);
    }
  });

  it("takes Stage's switches but keeps the clock and the control scale", () => {
    const next = stagePlayerFor(before('glass', { clock: true, scale: 125 }));
    expect(next).toEqual({ ...choosePreset(DEFAULT_LAYOUT, 'stage'), clock: true, scale: 125 });
    // Glass's blurred controls were its Floating player's; Stage's are its own.
    expect(next?.background).toBe('gradient');
  });

  it('keeps a switch the person changed on the old player', () => {
    const next = stagePlayerFor(before('arc', { title: false, next: false, timeline: 'accent' }));
    expect(next).toEqual({ ...choosePreset(DEFAULT_LAYOUT, 'stage'), title: false, next: false, timeline: 'accent' });
    expect(ticked({ ...before('arc'), player: next! })).toEqual(['arc']);
  });

  it('leaves a player picked by hand alone', () => {
    // Another preset on a Look, a Look's old preset on another Look, and the old preset with a switch changed.
    expect(stagePlayerFor(before('arc', choosePreset(DEFAULT_LAYOUT, 'cinema')))).toBeNull();
    expect(stagePlayerFor(before('crimson', { preset: 'streaming' }))).toBeNull();
    expect(stagePlayerFor(before('premiere', { size: 'large' }))).toBeNull();
    expect(stagePlayerFor(before('glass', { background: 'gradient' }))).toBeNull();
  });

  it('leaves a setup that was on no Look (Custom) alone', () => {
    expect(stagePlayerFor({ ...before('arc'), theme: 'nord' })).toBeNull();
    expect(stagePlayerFor({ ...before('afterglow'), accent: '#46c28e' })).toBeNull();
  });

  it('saves only the player and its done flag', async () => {
    const state = before('crimson', { clock: true });
    saved.set(PLAYER_LAYOUT_KEY, state.player);
    await switchToStage(frame(state));
    expect(writes).toEqual([PLAYER_LAYOUT_KEY, STAGE_SWITCH_KEY]);
    expect(saved.get(PLAYER_LAYOUT_KEY)).toEqual({ ...choosePreset(DEFAULT_LAYOUT, 'stage'), clock: true });
    expect(saved.get(STAGE_SWITCH_KEY)).toBe(true);
  });

  it('runs only once: a Look picked with its old player afterwards stays', async () => {
    const state = before('arc');
    saved.set(PLAYER_LAYOUT_KEY, state.player);
    await switchToStage(frame(state));
    saved.set(PLAYER_LAYOUT_KEY, state.player);
    writes.length = 0;
    await switchToStage(frame(state));
    expect(writes).toEqual([]);
    expect(saved.get(PLAYER_LAYOUT_KEY)).toEqual(state.player);
  });

  it('marks itself done without writing a player that was never saved (already Stage)', async () => {
    await switchToStage(frame(before('arc')));
    expect(writes).toEqual([STAGE_SWITCH_KEY]);
  });

  // 12-08: the update's new player is what updating brings, so a player picked by hand moves to Stage too.
  it('moves a player picked by hand to Stage too, keeping what the person changed on it', async () => {
    const picked = before('premiere', { ...choosePreset(DEFAULT_LAYOUT, 'tv'), title: false, clock: true, scale: 1.2 });
    saved.set(PLAYER_LAYOUT_KEY, picked.player);
    await switchToStage(frame(picked));
    expect(writes).toEqual([PLAYER_LAYOUT_KEY, STAGE_SWITCH_KEY]);
    expect(saved.get(PLAYER_LAYOUT_KEY)).toEqual({ ...choosePreset(DEFAULT_LAYOUT, 'stage'), title: false, clock: true, scale: 1.2 });
  });

  it('moves a Custom setup to Stage, and keeps Stage or a newer player picked since', () => {
    // Floating's blurred controls came with it, so Stage's own come instead; a switch changed from Cinema's stays.
    expect(stageFromPicked(before('arc', { ...choosePreset(DEFAULT_LAYOUT, 'floating') }).player)).toEqual(choosePreset(DEFAULT_LAYOUT, 'stage'));
    expect(stageFromPicked({ ...choosePreset(DEFAULT_LAYOUT, 'cinema'), next: true })).toEqual({ ...choosePreset(DEFAULT_LAYOUT, 'stage'), next: true });
    for (const preset of ['stage', 'bar', 'pills', 'reel'] as const) expect(stageFromPicked(choosePreset(DEFAULT_LAYOUT, preset)), preset).toBeNull();
  });

  it('leaves the rest of a Custom setup as it was', async () => {
    const custom = { ...before('arc', choosePreset(DEFAULT_LAYOUT, 'minimal')), theme: 'nord' };
    saved.set(PLAYER_LAYOUT_KEY, custom.player);
    await switchToStage(frame(custom));
    expect(writes).toEqual([PLAYER_LAYOUT_KEY, STAGE_SWITCH_KEY]);
    expect((saved.get(PLAYER_LAYOUT_KEY) as PlayerLayout).preset).toBe('stage');
  });

  it('leaves everything for the next start when settings cannot be read', async () => {
    failReads = true;
    await expect(switchToStage(frame(before('arc')))).rejects.toThrow();
    expect(writes).toEqual([]);
  });
});
