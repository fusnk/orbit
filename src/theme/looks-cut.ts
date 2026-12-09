/**
 * Four Looks were cut on 2026-11-20: Orbit, Marquee, Aurora and Couch. Someone
 * on one of them lands on Orbit Arc the next time Orbit starts, once.
 *
 * A Look isn't saved as such: it is the settings it set (looks.ts), so the Look
 * someone is on is read from its frame, the menu's place and the player's
 * preset, which each of the four had to itself (Orbit's centred top bar with
 * the Orbit player, Marquee's rail with Cinema, Aurora's bottom pill with
 * Floating, Couch's sidebar with the TV player). Its theme, cards or type may
 * have been changed since and it is still that Look underneath, unless the rest
 * is closer to one of the Looks that stay (Glass with its pill moved down).
 *
 * Then each setting the cut Look set that still holds its value becomes Orbit
 * Arc's, and every one the person changed by hand stays theirs: Orbit with
 * landscape cards becomes Orbit Arc with landscape cards. A picked accent, the
 * menu's pages, the player's clock and everything outside the Look are left as
 * they are. Where a Look kept the person's own fonts or scale beside its own
 * (the "Restore my previous setup" snapshot), theirs come back.
 *
 * Only appearance settings are read and written; watch data, the library and
 * accounts are never touched.
 */
import * as v from 'valibot';
import { settings } from '../lib/ipc';
import { choosePreset, PLAYER_LAYOUT_KEY, parsePlayerLayout, PRESETS, type PlayerLayout, type Preset } from '../rooms/player/layout';
import { APPEARANCE_DEFAULTS, parseAppearance } from './appearance';
import { DEFAULT_FONTS, FONT_PAIRS, type FontPairId } from './fonts';
import { NavLayoutSchema, parseNavLayout, type NavLayout } from './layout';
import { findLook, LOOK_BACKUP_KEY, LOOK_FIELDS, LOOKS, type LookAppearance } from './looks';

/** Set once the migration has run: a frame chosen by hand afterwards is the person's and stays. */
export const LOOKS_CUT_KEY = 'appearance.looks-cut';

const THEME_KEY = 'theme';
const FONTS_KEY = 'theme.fonts';
const LAYOUT_KEY = 'theme.layout';
const APPEARANCE_KEY = 'appearance';

/** What a cut Look set, as it was in looks.ts. */
interface CutLook {
  id: 'orbit' | 'marquee' | 'aurora' | 'couch';
  theme: string;
  appearance: LookAppearance;
  nav: Pick<NavLayout, 'position'> & Partial<Pick<NavLayout, 'align' | 'place'>>;
  player: Preset;
  size?: PlayerLayout['size'];
  fonts?: FontPairId;
  scale?: number;
}

const STOCK = Object.fromEntries(LOOK_FIELDS.map((key) => [key, APPEARANCE_DEFAULTS[key]])) as unknown as LookAppearance;

export const CUT_LOOKS: readonly CutLook[] = [
  { id: 'orbit', theme: 'dark', appearance: STOCK, nav: { position: 'top', align: 'center' }, player: 'orbit' },
  { id: 'marquee', theme: 'royal', fonts: 'orbit', appearance: { ...STOCK, glow: 'subtle', heroStyle: 'spotlight', detailLayout: 'showcase', corners: 'sharp', posterSize: 'large' }, nav: { position: 'rail' }, player: 'cinema' },
  { id: 'aurora', theme: 'stremio', fonts: 'grotesk', appearance: { ...STOCK, tint: true, heroStyle: 'split', detailBackground: 'color', corners: 'round', rowStyle: 'landscape' }, nav: { position: 'dock', place: 'bottom' }, player: 'floating' },
  { id: 'couch', theme: 'ember', fonts: 'montserrat', appearance: { ...STOCK, posterSize: 'large' }, nav: { position: 'sidebar' }, player: 'tv', size: 'large', scale: 150 },
];

/** The settings the migration reads, as saved (null when never saved). */
export interface SavedLookSettings {
  theme: unknown;
  fonts: unknown;
  nav: unknown;
  player: unknown;
  appearance: unknown;
  backup: unknown;
}

const object = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/**
 * The menu as Orbit showed it before the cut. One never saved, or unreadable, was the top bar then (Orbit's own);
 * read through today's defaults it would be Orbit Arc's, and someone who saved only a player switch would keep the
 * Orbit player under the Arc bar.
 */
function navBefore(value: unknown): NavLayout {
  return v.safeParse(NavLayoutSchema, value).success ? parseNavLayout(value) : { ...parseNavLayout(undefined), position: 'top', align: 'center' };
}

/** The player likewise: a preset never saved, or unknown, was Orbit's. */
function playerBefore(value: unknown): PlayerLayout {
  const preset = object(value).preset;
  return { ...parsePlayerLayout(value), preset: PRESETS.includes(preset as Preset) ? (preset as Preset) : 'orbit' };
}

/** How many of a Look's settings the saved ones hold: its theme, type, menu, player and each appearance field. */
function closeness(look: Pick<CutLook, 'theme' | 'appearance' | 'player' | 'fonts'> & { nav: Pick<NavLayout, 'position'> }, saved: SavedLookSettings): number {
  const appearance = parseAppearance(saved.appearance);
  const same = (yes: boolean) => (yes ? 1 : 0);
  return (
    same(saved.theme === look.theme) +
    same(look.fonts !== undefined && saved.fonts === look.fonts) +
    same(navBefore(saved.nav).position === look.nav.position) +
    same(playerBefore(saved.player).preset === look.player) +
    LOOK_FIELDS.reduce((sum, key) => sum + same(appearance[key] === look.appearance[key]), 0)
  );
}

/** The cut Look the saved settings show, if any: its frame, and nothing closer to a Look that stays. */
export function cutLookOf(saved: SavedLookSettings): CutLook | undefined {
  const nav = navBefore(saved.nav);
  const preset = playerBefore(saved.player).preset;
  const look = CUT_LOOKS.find(
    (cut) =>
      cut.player === preset &&
      cut.nav.position === nav.position &&
      (cut.nav.align === undefined || cut.nav.align === nav.align) &&
      (cut.nav.place === undefined || cut.nav.place === nav.place),
  );
  if (!look) return undefined;
  const score = closeness(look, saved);
  return LOOKS.some((kept) => closeness({ ...kept, player: kept.player.preset }, saved) > score) ? undefined : look;
}

/** The person's own value kept beside a Look's in the snapshot, while the Look's is still the one on screen. */
function ownBeside<T>(backup: Record<string, unknown>, key: string, current: T, valid: (value: unknown) => value is T): T | undefined {
  const { own, look } = object(backup[key]);
  return look === current && valid(own) ? own : undefined;
}

const isFontPair = (value: unknown): value is FontPairId => FONT_PAIRS.some((pair) => pair.id === value);
const isScale = (value: unknown): value is number => typeof value === 'number' && value > 0;

/**
 * The settings to write to move someone from a cut Look to Orbit Arc, by key, the menu and the player (which
 * tell the cut Look) last; null when they aren't on one. Each value is the saved one with only the cut Look's
 * parts replaced, so anything else in it is kept as saved.
 */
export function cutLookChanges(saved: SavedLookSettings): [string, unknown][] | null {
  const look = cutLookOf(saved);
  const arc = findLook('arc');
  if (!look || !arc) return null;
  const changes: [string, unknown][] = [];
  const backup = object(saved.backup);

  if (saved.theme === look.theme && look.theme !== arc.theme) changes.push([THEME_KEY, arc.theme]);

  // A cut Look's type: the person's own where the snapshot kept it, otherwise Orbit's (Arc has none of its own).
  if (look.fonts !== undefined && saved.fonts === look.fonts) changes.push([FONTS_KEY, ownBeside(backup, 'fonts', look.fonts, isFontPair) ?? DEFAULT_FONTS]);

  // The banner, title page, cards and corners: each still at the cut Look's value takes Arc's.
  const appearance = parseAppearance(saved.appearance);
  const patch: Record<string, unknown> = {};
  for (const key of LOOK_FIELDS) if (appearance[key] === look.appearance[key] && appearance[key] !== arc.appearance[key]) patch[key] = arc.appearance[key];
  // Couch's 150%: the person's own scale where the snapshot kept it, otherwise Orbit's.
  if (look.scale !== undefined && appearance.scale === look.scale) patch.scale = ownBeside(backup, 'scale', look.scale, isScale) ?? APPEARANCE_DEFAULTS.scale;
  if (Object.keys(patch).length) changes.push([APPEARANCE_KEY, { ...object(saved.appearance), ...patch }]);

  // The snapshot ("Restore my previous setup") stays, without the halves a cut Look kept beside its own.
  const dropFonts = look.fonts !== undefined && 'fonts' in backup;
  if ('scale' in backup || dropFonts) {
    const rest = { ...backup };
    delete rest.scale;
    if (dropFonts) delete rest.fonts;
    changes.push([LOOK_BACKUP_KEY, rest]);
  }

  // The player: Arc's preset, each switch the cut Look's preset set (and Couch's large controls) turned to Arc's,
  // each the person changed kept.
  const player = playerBefore(saved.player);
  const was: PlayerLayout = { ...choosePreset(player, look.player), ...(look.size ? { size: look.size } : {}) };
  const now = choosePreset(player, arc.player.preset);
  const next: Record<string, unknown> = { ...object(saved.player), ...player, preset: arc.player.preset };
  for (const key of Object.keys(now) as (keyof PlayerLayout)[]) if (key !== 'preset' && player[key] === was[key]) next[key] = now[key];
  changes.push([PLAYER_LAYOUT_KEY, next]);

  // The menu last: once it's Arc's, the cut Look can't be told any more. Only its place changes: the side, the top
  // bar's alignment and the pill's place (which the Arc bar doesn't use) stay for a menu picked by hand later.
  changes.push([LAYOUT_KEY, { ...object(saved.nav), ...navBefore(saved.nav), position: arc.nav.position }]);
  return changes;
}

const KEYS = [THEME_KEY, FONTS_KEY, LAYOUT_KEY, PLAYER_LAYOUT_KEY, APPEARANCE_KEY, LOOK_BACKUP_KEY];

/** What a run cut short meant to write, kept in the flag until it's done (only the keys the migration writes). */
function pendingOf(flag: unknown): [string, unknown][] | null {
  const pending = object(flag).pending;
  return Array.isArray(pending) ? pending.filter((entry): entry is [string, unknown] => Array.isArray(entry) && KEYS.includes(entry[0] as string)) : null;
}

/**
 * Runs once: moves someone on a cut Look to Orbit Arc. What it will write is saved first, so a run cut short (a
 * failed write, or past `deadline` while start-up has moved on) finishes those same changes next start, rather than
 * reading a half-moved setup as no cut Look at all. A failed read leaves it all for the next start.
 */
export async function migrateCutLooks(deadline = Infinity): Promise<void> {
  const flag = await settings.get(LOOKS_CUT_KEY);
  if (flag === true) return;
  let changes = pendingOf(flag);
  if (!changes) {
    const [theme, fonts, nav, player, appearance, backup] = await Promise.all(KEYS.map((key) => settings.get(key)));
    changes = cutLookChanges({ theme, fonts, nav, player, appearance, backup }) ?? [];
    if (Date.now() > deadline) return;
    if (changes.length) await settings.set(LOOKS_CUT_KEY, { pending: changes });
  }
  for (const [key, value] of changes) {
    if (Date.now() > deadline) return;
    await settings.set(key, value);
  }
  await settings.set(LOOKS_CUT_KEY, true);
}
