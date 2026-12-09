import { describe, expect, it } from 'vitest';
import { BACKGROUNDS, choosePreset, DEFAULT_LAYOUT, PRESETS as PLAYER_PRESETS } from '../rooms/player/layout';
import { APPEARANCE_DEFAULTS, CORNERS, DETAIL_BACKGROUNDS, DETAIL_LAYOUTS, GLOW, HERO_STYLES, POSTER_SIZES, ROW_STYLE_DEFAULTS } from './appearance';
import { NAV_ALIGNS, NAV_PLACES, NAV_POSITIONS, NAV_SIDES } from './layout';
import { FONT_PAIRS } from './fonts';
import { findLook, fontsFor, LOOK_FIELDS, LOOK_IDS, lookDefault, LOOKS, matchesLook, parseLookBackup, playerFor, type LookState } from './looks';
import { findPreset } from './palette';

describe('looks', () => {
  it('each refers only to themes and layout values Orbit has', () => {
    expect(LOOKS.map((look) => look.id)).toEqual([...LOOK_IDS]);
    for (const look of LOOKS) {
      expect(findPreset(look.theme), `${look.id}'s theme`).toBeDefined();
      expect(Object.keys(GLOW)).toContain(look.appearance.glow);
      expect(HERO_STYLES).toContain(look.appearance.heroStyle);
      expect(DETAIL_LAYOUTS).toContain(look.appearance.detailLayout);
      expect(DETAIL_BACKGROUNDS).toContain(look.appearance.detailBackground);
      expect(Object.keys(CORNERS)).toContain(look.appearance.corners);
      expect(Object.keys(POSTER_SIZES)).toContain(look.appearance.posterSize);
      expect(NAV_POSITIONS).toContain(look.nav.position);
      expect(NAV_SIDES).toContain(look.nav.side);
      expect(NAV_ALIGNS).toContain(look.nav.align);
      if (look.nav.place) expect(NAV_PLACES).toContain(look.nav.place);
      expect(PLAYER_PRESETS).toContain(look.player.preset);
      if (look.player.background) expect(BACKGROUNDS).toContain(look.player.background);
      if (look.fonts) expect(FONT_PAIRS.map((pair) => pair.id)).toContain(look.fonts);
    }
  });

  it('leave the glow at the stock level or below', () => {
    for (const look of LOOKS) expect(GLOW[look.appearance.glow], look.id).toBeLessThanOrEqual(GLOW.normal);
  });

  it('match the settings they set and nothing looser', () => {
    const arc = LOOKS[0]!;
    const stock: LookState = { theme: 'dark', accent: 'theme', appearance: arc.appearance, fonts: 'inter', nav: { position: 'arc', side: 'start', align: 'start' }, player: choosePreset(DEFAULT_LAYOUT, 'stage') };
    expect(matchesLook(arc, stock)).toBe(true);
    // The side and the alignment don't move the Arc bar; the clock isn't part of a Look.
    expect(matchesLook(arc, { ...stock, nav: { ...stock.nav, side: 'end', align: 'center' }, player: { ...stock.player, clock: true } })).toBe(true);
    expect(matchesLook(arc, { ...stock, theme: 'nord' })).toBe(false);
    // A Look shows its theme's own accent: another one picked since makes the setup custom.
    expect(matchesLook(arc, { ...stock, accent: '#46c28e' })).toBe(false);
    expect(matchesLook(arc, { ...stock, appearance: { ...arc.appearance, heroStyle: 'spotlight' } })).toBe(false);
    expect(matchesLook(arc, { ...stock, player: { ...stock.player, size: 'large' } })).toBe(false);
    // The floating pill's place counts only for a Look that uses the pill.
    expect(matchesLook(arc, { ...stock, nav: { ...stock.nav, place: 'top-end' } })).toBe(true);
    const glass = findLook('glass')!;
    const glassState: LookState = { ...stock, theme: glass.theme, appearance: glass.appearance, fonts: 'plex', nav: { ...glass.nav }, player: choosePreset(DEFAULT_LAYOUT, 'stage') };
    expect(matchesLook(glass, glassState)).toBe(true);
    expect(matchesLook(glass, { ...glassState, nav: { ...glass.nav, place: 'bottom' } })).toBe(false);
    // A top bar's alignment counts.
    const premiere = findLook('premiere')!;
    const premiereState: LookState = { ...stock, theme: premiere.theme, appearance: premiere.appearance, fonts: 'jakarta', nav: { ...premiere.nav }, player: choosePreset(DEFAULT_LAYOUT, 'stage') };
    expect(matchesLook(premiere, premiereState)).toBe(true);
    expect(matchesLook(premiere, { ...premiereState, nav: { ...premiere.nav, align: 'start' } })).toBe(false);
    // The person's own control scale doesn't make a Look custom.
    expect(matchesLook(arc, { ...stock, player: { ...stock.player, scale: 1.1 } })).toBe(true);
    // The fonts count only for a Look that sets them.
    expect(matchesLook(premiere, { ...premiereState, fonts: 'inter' })).toBe(false);
    expect(matchesLook(arc, { ...stock, fonts: 'editorial' })).toBe(true);
    // Every Look is told apart from the stock one.
    for (const look of LOOKS.slice(1)) expect(matchesLook(look, stock), look.id).toBe(false);
  });

  it('read a snapshot and drop an unreadable one', () => {
    for (const junk of [null, 0, '', [], {}, { theme: 'nope', accent: '#ffffff' }, { theme: 'dark', accent: 'red' }]) expect(parseLookBackup(junk)).toBeNull();
    const backup = parseLookBackup({ theme: 'nord', accent: '#88c0d0', appearance: { heroStyle: 'spotlight', glow: 'blinding' }, nav: { position: 'rail' }, player: { preset: 'tv' } });
    expect(backup?.theme).toBe('nord');
    expect(backup?.appearance.heroStyle).toBe('spotlight');
    expect(backup?.appearance.glow).toBe('normal');
    expect(backup?.nav.position).toBe('rail');
    expect(backup?.player.preset).toBe('tv');
    expect(backup?.accent).toBe('#88c0d0');
  });

  it("keep Orbit Arc to Orbit's own theme and pages, changing only the menu and the player", () => {
    const arc = findLook('arc')!;
    expect(arc.theme).toBe('dark');
    expect(arc.fonts).toBeUndefined();
    for (const key of LOOK_FIELDS) expect(arc.appearance[key], key).toBe(APPEARANCE_DEFAULTS[key]);
    const state: LookState = { theme: 'dark', accent: 'theme', appearance: arc.appearance, fonts: 'inter', nav: { position: 'arc', side: 'start', align: 'center' }, player: choosePreset(DEFAULT_LAYOUT, 'stage') };
    expect(matchesLook(arc, state)).toBe(true);
    expect(matchesLook(arc, { ...state, nav: { ...state.nav, position: 'top' } })).toBe(false);
    expect(matchesLook(arc, { ...state, player: choosePreset(DEFAULT_LAYOUT, 'orbit') })).toBe(false);
  });

  it('set the card shape: landscape for Crimson, posters for the rest', () => {
    expect(LOOKS.filter((look) => look.appearance.rowStyle === 'landscape').map((look) => look.id)).toEqual(['crimson']);
    for (const look of LOOKS) expect(ROW_STYLE_DEFAULTS).toContain(look.appearance.rowStyle);
    const crimson = findLook('crimson')!;
    const state: LookState = { theme: crimson.theme, accent: 'theme', appearance: crimson.appearance, fonts: 'inter', nav: { ...crimson.nav }, player: choosePreset(DEFAULT_LAYOUT, 'stage') };
    expect(matchesLook(crimson, state)).toBe(true);
    expect(matchesLook(crimson, { ...state, appearance: { ...crimson.appearance, rowStyle: 'poster' } })).toBe(false);
    // Snapshots from before the setting existed read as posters.
    expect(parseLookBackup({ theme: 'dark', accent: 'theme', appearance: { glow: 'off' } })?.appearance.rowStyle).toBe('poster');
    expect(parseLookBackup({ theme: 'dark', accent: 'theme', appearance: { rowStyle: 'landscape' } })?.appearance.rowStyle).toBe('landscape');
  });

  it('let rows overlap the banner in Crimson only, and read older snapshots as off', () => {
    expect(LOOKS.filter((look) => look.appearance.heroOverlap).map((look) => look.id)).toEqual(['crimson']);
    const crimson = findLook('crimson')!;
    const state: LookState = { theme: crimson.theme, accent: 'theme', appearance: crimson.appearance, fonts: 'inter', nav: { ...crimson.nav }, player: choosePreset(DEFAULT_LAYOUT, 'stage') };
    expect(matchesLook(crimson, { ...state, appearance: { ...crimson.appearance, heroOverlap: false } })).toBe(false);
    expect(parseLookBackup({ theme: 'dark', accent: 'theme', appearance: { glow: 'off' } })?.appearance.heroOverlap).toBe(false);
  });

  it('drop the scale an older snapshot kept beside a Look that set one', () => {
    expect(parseLookBackup({ theme: 'dark', accent: 'theme', scale: { own: 110, look: 150 } })).not.toHaveProperty('scale');
  });

  it("read a snapshot's accent as the theme's colour when it has none or the sentinel", () => {
    expect(parseLookBackup({ theme: 'crimson', accent: 'theme' })?.accent).toBe('theme');
    expect(parseLookBackup({ theme: 'crimson' })?.accent).toBe('theme');
  });
});

describe('a new install', () => {
  it('starts on Orbit Arc', async () => {
    const { DEFAULT_NAV_LAYOUT } = await import('./layout');
    const { DEFAULT_PRESET } = await import('./palette');
    const { DEFAULT_FONTS } = await import('./fonts');
    const appearance = Object.fromEntries(LOOK_FIELDS.map((key) => [key, APPEARANCE_DEFAULTS[key]])) as LookState['appearance'];
    const state: LookState = { theme: DEFAULT_PRESET.id, accent: 'theme', appearance, fonts: DEFAULT_FONTS, nav: DEFAULT_NAV_LAYOUT, player: DEFAULT_LAYOUT };
    expect(LOOKS.filter((look) => matchesLook(look, state)).map((look) => look.id)).toEqual(['arc']);
  });
});

describe('the interface scale', () => {
  it('is no Look’s: it stays the person’s own', () => {
    for (const look of LOOKS) expect(look, look.id).not.toHaveProperty('scale');
    expect(lookDefault(findLook('premiere')!, 'scale')).toBe(APPEARANCE_DEFAULTS.scale);
  });
});

describe('Looks that differ', () => {
  it('each bring a different frame, not only colours', () => {
    const frame = (look: (typeof LOOKS)[number]) =>
      JSON.stringify([look.nav.position, look.nav.align, look.nav.place, look.appearance.heroStyle, look.appearance.rowStyle, look.appearance.corners, look.appearance.posterSize, look.player.preset, look.fonts]);
    expect(new Set(LOOKS.map(frame)).size).toBe(LOOKS.length);
    expect(new Set(LOOKS.filter((look) => look.id !== 'arc').map((look) => look.theme)).size).toBe(LOOKS.length - 1);
  });

  it("leave the person's own fonts in Orbit Arc and Crimson", () => {
    expect(LOOKS.filter((look) => !look.fonts).map((look) => look.id)).toEqual(['arc', 'crimson']);
  });
});

describe("a Look's fonts", () => {
  const premiere = findLook('premiere')!;
  const crimson = findLook('crimson')!;

  it("set the Look's and keep the person's own beside them", () => {
    expect(fontsFor(premiere, 'plex', undefined)).toEqual({ fonts: 'jakarta', saved: { own: 'plex', look: 'jakarta' } });
    expect(fontsFor(findLook('afterglow')!, 'jakarta', { own: 'plex', look: 'jakarta' })).toEqual({ fonts: 'editorial', saved: { own: 'plex', look: 'editorial' } });
  });

  it("give the person's own back for a Look without them, unless changed by hand since", () => {
    expect(fontsFor(crimson, 'jakarta', { own: 'plex', look: 'jakarta' })).toEqual({ fonts: 'plex', saved: undefined });
    expect(fontsFor(crimson, 'grotesk', { own: 'plex', look: 'jakarta' })).toEqual({ fonts: 'grotesk', saved: undefined });
  });

  it('read from a snapshot only when both halves are font pairs', () => {
    const base = { theme: 'dark', accent: 'theme' };
    expect(parseLookBackup({ ...base, fonts: { own: 'plex', look: 'orbit' } })?.fonts).toEqual({ own: 'plex', look: 'orbit' });
    for (const junk of [undefined, 'orbit', { own: 'plex' }, { own: 'comic-sans', look: 'orbit' }]) expect(parseLookBackup({ ...base, fonts: junk })?.fonts).toBeUndefined();
  });
});

describe('a Look’s player', () => {
  it('keeps the person’s control scale', () => {
    const custom = { ...DEFAULT_LAYOUT, scale: 0.8 };
    for (const look of LOOKS) expect(playerFor(look, custom).scale, look.id).toBe(0.8);
  });
});

describe('"Reset this section" with a Look on', () => {
  it('goes back to the Look’s own values, not Orbit’s, for what the Look sets', () => {
    const premiere = findLook('premiere')!;
    expect(lookDefault(premiere, 'tint')).toBe(true);
    expect(lookDefault(premiere, 'heroStyle')).toBe('carousel');
    expect(lookDefault(premiere, 'corners')).toBe('round');
    // Premiere leaves the glow as stock, and so does the reset.
    expect(lookDefault(premiere, 'glow')).toBe(APPEARANCE_DEFAULTS.glow);
  });

  it('uses Orbit’s defaults for rows no Look sets, and for everything without a Look', () => {
    expect(lookDefault(findLook('premiere')!, 'logos')).toBe(APPEARANCE_DEFAULTS.logos);
    expect(lookDefault(undefined, 'tint')).toBe(APPEARANCE_DEFAULTS.tint);
    expect(lookDefault(undefined, 'scale')).toBe(APPEARANCE_DEFAULTS.scale);
  });
});
