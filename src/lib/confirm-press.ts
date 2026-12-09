/**
 * Two-press buttons (Delete, Remove): the first press arms one, the second does it. A double-click is two presses,
 * so it went straight through the confirm step. A press this soon after arming is taken as the same one.
 */
export const CONFIRM_GAP_MS = 400;

/** Arms `button` now. */
export function arm(button: HTMLElement): void {
  button.dataset.armed = String(performance.now());
}

/** Armed long enough ago that this press is a second, considered one. */
export function confirmed(button: HTMLElement): boolean {
  const at = Number(button.dataset.armed);
  return !!button.dataset.armed && (!Number.isFinite(at) || performance.now() - at >= CONFIRM_GAP_MS);
}
