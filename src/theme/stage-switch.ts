/**
 * The Stage player became every Look's player on 2026-12-04. Someone still on
 * a Look with its old built-in player (Orbit Arc's Arc, Crimson's Theater,
 * Premiere's and Afterglow's Streaming, Glass's Floating) moves to Stage the
 * next time Orbit starts, once, so the Look picker ticks their Look again.
 *
 * "On a Look" is what the picker ticked before the update: every setting the
 * Look sets still holds its value, its old player included. Anyone else (a
 * player picked by hand, or a setup that was already "Custom") moves to Stage
 * too, once (the update's new player, advertised as what updating brings):
 * their Look and the rest of their setup stay as they were.
 * The new player takes Stage's own switches where the old player's were
 * left as they came; a switch the person changed (the title off, the Accent
 * timeline), the clock and the control scale stay theirs.
 *
 * Only the player's layout is written; watch data, the library and accounts
 * are never touched.
 */
import { settings } from '../lib/ipc';
import { choosePreset, parsePlayerLayout, PLAYER_LAYOUT_KEY, type PlayerLayout } from '../rooms/player/layout';
import { appearance } from './appearance';
import { currentAccentChoice, currentFonts, currentThemeId } from './engine';
import { currentNavLayout } from './layout';
import { LOOK_FIELDS, LOOKS, matchesLook, playerFor, type LookId, type LookPreset, type LookState } from './looks';

/** Set once the switch has run: a player picked by hand afterwards is the person's and stays. */
export const STAGE_SWITCH_KEY = 'player.stage-switch';

/** Each Look's player before Stage, as it was in looks.ts. */
export const OLD_PLAYERS: Record<LookId, LookPreset['player']> = {
  arc: { preset: 'arc' },
  crimson: { preset: 'theater' },
  premiere: { preset: 'streaming' },
  glass: { preset: 'floating', background: 'blur' },
  afterglow: { preset: 'streaming' },
};

/** The player to save for someone on a Look with its old player, or null when they aren't on one. */
export function stagePlayerFor(state: LookState): PlayerLayout | null {
  const look = LOOKS.find((look) => matchesLook({ ...look, player: OLD_PLAYERS[look.id] }, state));
  if (!look) return null;
  const was: PlayerLayout = { ...choosePreset(state.player, OLD_PLAYERS[look.id].preset), ...OLD_PLAYERS[look.id] };
  const stage = playerFor(look, state.player);
  const kept = (Object.keys(stage) as (keyof PlayerLayout)[]).filter((key) => key !== 'preset' && state.player[key] !== was[key]);
  return { ...stage, ...Object.fromEntries(kept.map((key) => [key, state.player[key]])) };
}

/**
 * Stage for a player picked by hand (or on a Custom setup), keeping what the person changed on it: each switch set
 * apart from that player's own (`choosePreset`), the clock and the control scale. Null when it's Stage already, or
 * one of the newer players that came with it (Bar, Pills, Reel), picked since.
 */
export function stageFromPicked(player: PlayerLayout): PlayerLayout | null {
  if (MOVED_ALREADY.includes(player.preset)) return null;
  const was = choosePreset(player, player.preset);
  const stage = choosePreset(player, 'stage');
  const kept = (Object.keys(stage) as (keyof PlayerLayout)[]).filter((key) => key !== 'preset' && player[key] !== was[key]);
  return { ...stage, ...Object.fromEntries(kept.map((key) => [key, player[key]])), ...(player.scale !== undefined ? { scale: player.scale } : {}) };
}
const MOVED_ALREADY: readonly PlayerLayout['preset'][] = ['stage', 'bar', 'pills', 'reel'];

/** The Look settings on screen, but the player (read from its saved layout). */
function liveState(): Omit<LookState, 'player'> {
  const now = appearance();
  return {
    theme: currentThemeId(),
    accent: currentAccentChoice(),
    appearance: Object.fromEntries(LOOK_FIELDS.map((key) => [key, now[key]])) as unknown as LookState['appearance'],
    fonts: currentFonts(),
    nav: currentNavLayout(),
  };
}

/**
 * Runs once, after the theme and appearance have loaded. A player never saved is already Stage (the new
 * default) and needs nothing; any other saved player moves to Stage. A failed read leaves it all for the next start.
 */
export async function switchToStage(state: () => Omit<LookState, 'player'> = liveState): Promise<void> {
  if ((await settings.get(STAGE_SWITCH_KEY)) === true) return;
  const saved = await settings.get(PLAYER_LAYOUT_KEY);
  if (saved !== null && saved !== undefined) {
    const player = parsePlayerLayout(saved);
    const next = stagePlayerFor({ ...state(), player }) ?? stageFromPicked(player);
    if (next) await settings.set(PLAYER_LAYOUT_KEY, next);
  }
  await settings.set(STAGE_SWITCH_KEY, true);
}
