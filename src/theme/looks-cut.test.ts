import { beforeEach, describe, expect, it, vi } from 'vitest';

// Just enough of the settings store to run the migration against.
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

const { choosePreset, DEFAULT_LAYOUT } = await import('../rooms/player/layout');
const { APPEARANCE_DEFAULTS } = await import('./appearance');
const { findLook, LOOK_BACKUP_KEY, LOOKS } = await import('./looks');
const { CUT_LOOKS, cutLookChanges, cutLookOf, LOOKS_CUT_KEY, migrateCutLooks } = await import('./looks-cut');
type Saved = Parameters<typeof cutLookChanges>[0];

const NOTHING: Saved = { theme: null, fonts: null, nav: null, player: null, appearance: null, backup: null };
/** The settings a Look left, the way applyLook saved them. */
function setupOf(id: string, extra: Partial<Saved> = {}): Saved {
  const cut = CUT_LOOKS.find((look) => look.id === id);
  if (cut) {
    const player = { ...choosePreset(DEFAULT_LAYOUT, cut.player), ...(cut.size ? { size: cut.size } : {}) };
    const appearance = { ...APPEARANCE_DEFAULTS, ...cut.appearance, ...(cut.scale ? { scale: cut.scale } : {}) };
    return { ...NOTHING, theme: cut.theme, fonts: cut.fonts ?? 'inter', nav: { side: 'start', align: 'center', place: 'bottom', items: [], ...cut.nav }, player, appearance, ...extra };
  }
  const look = findLook(id)!;
  return { ...NOTHING, theme: look.theme, fonts: look.fonts ?? 'inter', nav: { place: 'bottom', items: [], ...look.nav }, player: { ...choosePreset(DEFAULT_LAYOUT, look.player.preset), ...look.player }, appearance: { ...APPEARANCE_DEFAULTS, ...look.appearance }, ...extra };
}
const changes = (setup: Saved) => Object.fromEntries(cutLookChanges(setup) ?? []) as Record<string, Record<string, unknown> | string>;

describe('the Looks cut on 2026-11-20', () => {
  it('are gone from the Looks, and their ids find nothing', () => {
    for (const id of ['orbit', 'marquee', 'aurora', 'couch']) expect(findLook(id), id).toBeUndefined();
    expect(LOOKS.map((look) => look.id)).toEqual(['arc', 'crimson', 'premiere', 'glass', 'afterglow']);
  });

  it('are each told by their frame', () => {
    for (const cut of CUT_LOOKS) expect(cutLookOf(setupOf(cut.id))?.id, cut.id).toBe(cut.id);
  });

  it('leave the Looks that stay as they are', () => {
    for (const look of LOOKS) expect(cutLookChanges(setupOf(look.id)), look.id).toBeNull();
  });

  it('move an Orbit with nothing saved (an older install never changed) to Orbit Arc', () => {
    expect(changes(NOTHING)).toMatchObject({ 'theme.layout': { position: 'arc' }, 'player.layout': { preset: 'stage' } });
  });

  it('leave a setup that is no cut Look alone', () => {
    // A side menu with Orbit's player, a top bar aligned after the wordmark with Orbit's player, a pill along the top.
    expect(cutLookChanges(setupOf('orbit', { nav: { position: 'sidebar' } }))).toBeNull();
    expect(cutLookChanges(setupOf('orbit', { nav: { position: 'top', align: 'start' } }))).toBeNull();
    expect(cutLookChanges(setupOf('aurora', { nav: { position: 'dock', place: 'top' } }))).toBeNull();
  });

  it('leave Glass with its pill moved to the bottom on Glass (closer to it than to Aurora)', () => {
    const glass = setupOf('glass', { nav: { position: 'dock', side: 'start', align: 'center', place: 'bottom' } });
    expect(cutLookOf({ ...glass })).toBeUndefined();
  });

  it('move Premiere with the Orbit player picked by hand nowhere: it is still Premiere', () => {
    expect(cutLookChanges(setupOf('premiere', { player: choosePreset(DEFAULT_LAYOUT, 'orbit') }))).toBeNull();
  });
});

describe('Orbit to Orbit Arc', () => {
  it("keeps the person's landscape cards, accent and menu pages, and changes only the bar and the player", () => {
    const items = [{ id: 'home', label: 'Start', hidden: false }, { id: 'live', label: null, hidden: true }];
    const setup = setupOf('orbit', { appearance: { ...APPEARANCE_DEFAULTS, rowStyle: 'landscape', motion: 'reduce' }, nav: { position: 'top', side: 'start', align: 'center', place: 'bottom', items } });
    const result = changes(setup);
    expect(Object.keys(result).sort()).toEqual(['player.layout', 'theme.layout']);
    expect(result['theme.layout']).toMatchObject({ position: 'arc', items });
    expect(result['player.layout']).toMatchObject({ preset: 'stage' });
    expect(cutLookOf({ ...setup, nav: result['theme.layout'], player: result['player.layout'] })).toBeUndefined();
  });

  it("keeps a player switch the person changed, and the clock and control scale", () => {
    const player = { ...choosePreset(DEFAULT_LAYOUT, 'orbit'), timeline: 'chapters', clock: true, scale: 1.2 };
    expect(changes(setupOf('orbit', { player }))['player.layout']).toEqual({ ...player, preset: 'stage' });
  });

  it('keeps a theme of the person’s own', () => {
    expect(changes(setupOf('orbit', { theme: 'nord' }))).not.toHaveProperty('theme');
  });
});

describe('Marquee, Aurora and Couch to Orbit Arc', () => {
  it("Marquee: its wine theme, billboard type, banner and posters become Arc's; cards set by hand stay", () => {
    const setup = setupOf('marquee', { appearance: { ...APPEARANCE_DEFAULTS, ...CUT_LOOKS[1]!.appearance, rowStyle: 'landscape' }, backup: { theme: 'nord', accent: 'theme', fonts: { own: 'plex', look: 'orbit' } } });
    const result = changes(setup);
    expect(result.theme).toBe('dark');
    expect(result['theme.fonts']).toBe('plex');
    expect(result.appearance).toMatchObject({ heroStyle: 'card', detailLayout: 'classic', corners: 'classic', posterSize: 'standard', glow: 'normal', rowStyle: 'landscape' });
    expect(result['theme.layout']).toMatchObject({ position: 'arc' });
    // Cinema had no next button; Arc does.
    expect(result['player.layout']).toMatchObject({ preset: 'stage', next: true });
    // The snapshot keeps its restore point, without the type it kept beside Marquee's.
    expect(result[LOOK_BACKUP_KEY]).toEqual({ theme: 'nord', accent: 'theme' });
  });

  it("Aurora: a theme picked by hand and its accent stay; its bottom pill's place is kept for a later pill", () => {
    const setup = setupOf('aurora', { theme: 'nord' });
    const result = changes(setup);
    expect(result).not.toHaveProperty('theme');
    expect(result['theme.fonts']).toBe('inter');
    expect(result.appearance).toMatchObject({ tint: false, heroStyle: 'card', detailBackground: 'normal', corners: 'classic', rowStyle: 'poster' });
    expect(result['theme.layout']).toMatchObject({ position: 'arc', place: 'bottom' });
    expect(result['player.layout']).toMatchObject({ preset: 'stage', background: 'gradient', timeline: 'line' });
  });

  it("Couch: the person's own scale comes back from the snapshot, else Orbit's 100%; its large controls go", () => {
    const withBackup = changes(setupOf('couch', { backup: { theme: 'dark', accent: '#46c28e', scale: { own: 110, look: 150 }, fonts: { own: 'plex', look: 'montserrat' } } }));
    expect(withBackup.appearance).toMatchObject({ scale: 110, posterSize: 'standard' });
    expect(withBackup['theme.fonts']).toBe('plex');
    expect(withBackup[LOOK_BACKUP_KEY]).toEqual({ theme: 'dark', accent: '#46c28e' });
    expect(withBackup['player.layout']).toMatchObject({ preset: 'stage', size: 'standard' });
    expect(withBackup.theme).toBe('dark');
    const without = changes(setupOf('couch'));
    expect(without.appearance).toMatchObject({ scale: 100 });
    expect(without).not.toHaveProperty(LOOK_BACKUP_KEY);
  });

  it('Couch: a scale and type changed by hand since stay', () => {
    const result = changes(setupOf('couch', { fonts: 'editorial', appearance: { ...APPEARANCE_DEFAULTS, posterSize: 'large', scale: 125 } }));
    expect(result).not.toHaveProperty('theme.fonts');
    expect(result.appearance).toMatchObject({ scale: 125, posterSize: 'standard' });
  });

  it('keeps what else is saved beside the settings it changes', () => {
    const result = changes(setupOf('couch', { appearance: { ...APPEARANCE_DEFAULTS, posterSize: 'large', scale: 150, wallpaperDim: 'strong', future: 'kept' } }));
    expect(result.appearance).toMatchObject({ wallpaperDim: 'strong', future: 'kept' });
  });
});

describe('legacy and unreadable settings', () => {
  it('read a junk menu and player as Orbit showed them before the cut: its top bar and player, so Orbit Arc next', () => {
    const junk = { ...NOTHING, theme: 'mine-1700000000', fonts: 'comic-sans', nav: 'sidebar', player: { preset: 'retro' }, appearance: { heroStyle: 'wobbly' } };
    expect(cutLookOf(junk)?.id).toBe('orbit');
    expect(changes(junk)).toMatchObject({ 'theme.layout': { position: 'arc' }, 'player.layout': { preset: 'stage' } });
    expect(changes(junk)).not.toHaveProperty('theme');
  });

  it("read a menu or player never saved as Orbit's, beside the other one saved", () => {
    // A player switch changed on Orbit, the menu never touched; and the menu's pages renamed, the player never touched.
    const clock = setupOf('orbit', { nav: null, player: { ...choosePreset(DEFAULT_LAYOUT, 'orbit'), clock: true } });
    expect(changes(clock)).toMatchObject({ 'theme.layout': { position: 'arc' }, 'player.layout': { preset: 'stage', clock: true } });
    const renamed = setupOf('orbit', { player: null, nav: { position: 'top', items: [{ id: 'home', label: 'Start', hidden: false }] } });
    expect(changes(renamed)).toMatchObject({ 'theme.layout': { position: 'arc', items: [{ id: 'home', label: 'Start', hidden: false }] }, 'player.layout': { preset: 'stage' } });
  });

  it('leave unknown theme and font ids alone on a cut Look', () => {
    // A theme of the person's own (or one a newer Orbit has) and a font pair this Orbit doesn't know.
    const result = changes(setupOf('couch', { theme: 'mine-1700000000', fonts: 'comic-sans', appearance: { heroStyle: 'wobbly', scale: 150 } }));
    expect(result).not.toHaveProperty('theme');
    expect(result).not.toHaveProperty('theme.fonts');
    expect(result['theme.layout']).toMatchObject({ position: 'arc' });
    expect(result.appearance).toMatchObject({ heroStyle: 'wobbly', scale: 100 });
  });

  it('a snapshot that isn’t an object stays as it is', () => {
    expect(changes(setupOf('orbit', { backup: 'junk' }))).not.toHaveProperty(LOOK_BACKUP_KEY);
  });
});

describe('the migration at start-up', () => {
  beforeEach(() => {
    saved.clear();
    writes.length = 0;
    failReads = false;
  });

  const save = (setup: Saved) => {
    const keys: Record<keyof Saved, string> = { theme: 'theme', fonts: 'theme.fonts', nav: 'theme.layout', player: 'player.layout', appearance: 'appearance', backup: LOOK_BACKUP_KEY };
    for (const [field, key] of Object.entries(keys)) if (setup[field as keyof Saved] !== null) saved.set(key, setup[field as keyof Saved]);
  };

  it('moves someone on Orbit to Orbit Arc once, writing only appearance settings', async () => {
    save(setupOf('orbit', { appearance: { ...APPEARANCE_DEFAULTS, rowStyle: 'landscape' } }));
    saved.set('library.watched', ['tt1']);
    await migrateCutLooks();
    expect((saved.get('theme.layout') as { position: string }).position).toBe('arc');
    expect((saved.get('player.layout') as { preset: string }).preset).toBe('stage');
    expect((saved.get('appearance') as { rowStyle: string }).rowStyle).toBe('landscape');
    expect(saved.get(LOOKS_CUT_KEY)).toBe(true);
    expect(writes).toEqual([LOOKS_CUT_KEY, 'player.layout', 'theme.layout', LOOKS_CUT_KEY]);
    expect(saved.get('library.watched')).toEqual(['tt1']);
  });

  it('runs once: the top bar picked by hand afterwards stays', async () => {
    save(setupOf('orbit'));
    await migrateCutLooks();
    saved.set('theme.layout', { position: 'top', align: 'center' });
    saved.set('player.layout', choosePreset(DEFAULT_LAYOUT, 'orbit'));
    writes.length = 0;
    await migrateCutLooks();
    expect(writes).toEqual([]);
    expect((saved.get('theme.layout') as { position: string }).position).toBe('top');
  });

  it('only marks itself done on a Look that stays', async () => {
    save(setupOf('crimson'));
    await migrateCutLooks();
    expect(writes).toEqual([LOOKS_CUT_KEY]);
  });

  it('finishes a run cut short by a failed write next start, with the same changes', async () => {
    save(setupOf('marquee'));
    const set = saved.set.bind(saved);
    // The player's write fails, after the theme, type and appearance have been written.
    let failOn: string | null = 'player.layout';
    saved.set = (key: string, value: unknown) => {
      if (key === failOn && writes.at(-1) === key) throw new Error('disk full');
      return set(key, value);
    };
    await expect(migrateCutLooks()).rejects.toThrow();
    expect(saved.get('theme')).toBe('dark');
    expect(saved.get(LOOKS_CUT_KEY)).toMatchObject({ pending: expect.any(Array) });
    failOn = null;
    saved.set = set;
    await migrateCutLooks();
    expect(saved.get(LOOKS_CUT_KEY)).toBe(true);
    expect((saved.get('theme.layout') as { position: string }).position).toBe('arc');
    expect((saved.get('player.layout') as { preset: string }).preset).toBe('stage');
  });

  it('stops writing once start-up has moved on, and finishes next start', async () => {
    save(setupOf('couch'));
    await migrateCutLooks(Date.now() - 1);
    expect(writes).toEqual([]);
    await migrateCutLooks();
    expect((saved.get('theme.layout') as { position: string }).position).toBe('arc');
    expect(saved.get(LOOKS_CUT_KEY)).toBe(true);
  });

  it("tries again next time when the settings can't be read", async () => {
    failReads = true;
    await expect(migrateCutLooks()).rejects.toThrow();
    failReads = false;
    expect(saved.has(LOOKS_CUT_KEY)).toBe(false);
  });
});
