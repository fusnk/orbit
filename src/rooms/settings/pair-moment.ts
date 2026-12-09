/**
 * The pure part of Orbit Connect's pairing card (pair-card.ts): how long the
 * number on screen stays good, and what became of it once Rust stops showing
 * it. Rust only drops a pairing (paired, turned down, or lapsed after
 * `SESSION_TIME`), so the card works out which from the device list and the
 * time.
 */
import type { ConnectPrompt, ConnectStatus } from '../../lib/connect';

/** How long a number stays good: Rust's `SESSION_TIME` (src-tauri/src/connect/pairing.rs). */
export const PAIR_SECONDS = 120;

/**
 * Rust's clock starts when the pairing starts, the card's when it first shows the number (a moment
 * later), so a pairing gone this close to the end lapsed rather than being turned down.
 */
const LAPSE_SLACK = 3;

/** Whole seconds the number has left, counted from when it was first shown (`seenAt`, ms). */
export const secondsLeft = (seenAt: number, now: number): number => Math.max(0, Math.ceil(PAIR_SECONDS - (now - seenAt) / 1000));

/** How a pairing on screen ended. */
export type PairEnd = 'paired' | 'expired' | 'stopped';

/** What became of `prompt` in `next`: null while it's still the pairing on screen. */
export function pairEnd(prompt: ConnectPrompt, next: ConnectStatus, seenAt: number, now: number): PairEnd | null {
  if (next.running && next.prompt?.id === prompt.id && next.prompt.sas === prompt.sas) return null;
  const device = next.running ? next.devices.find((d) => d.id === prompt.id) : undefined;
  if (device?.paired && !device.repair) return 'paired';
  return secondsLeft(seenAt, now) <= LAPSE_SLACK ? 'expired' : 'stopped';
}

/** The six digits as the card shows them: three, a gap, three. */
export const digitGroups = (sas: string): [string[], string[]] => [sas.slice(0, 3).split(''), sas.slice(3, 6).split('')];
