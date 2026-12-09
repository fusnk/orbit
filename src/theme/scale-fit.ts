/**
 * The interface scale a window has room for. 150% is for a TV across the room; in a small window
 * it laid the page out at 640×400 (from 960×600), too small for its own episode rows, Theme Studio and player bars.
 * The scale chosen steps down while it would make the page smaller than Orbit's smallest window
 * (tauri.conf.json minWidth/minHeight): 150% stays from a 1440×900 window up, 125% from 1200×750, and so on.
 * No imports, so the layout tests can use it in Node.
 */
export const SCALES = [80, 90, 100, 110, 125, 150] as const;

/** Orbit's smallest window, in CSS pixels at 100%: the smallest page every screen is laid out for. */
const SMALLEST_PAGE = { width: 960, height: 600 } as const;

/** The scale (percent) for a window `width` × `height` in CSS pixels at 100%; never above the one chosen, never below 100% by this. */
export function fittedScale(chosen: number, width: number, height: number): number {
  if (chosen <= 100 || !(width > 0 && height > 0)) return chosen;
  // Half a pixel's grace: a window of exactly 1.5 × the smallest page, rounded by the OS, keeps 150%.
  const roomFor = (scale: number) => (width * 100) / scale >= SMALLEST_PAGE.width - 0.5 && (height * 100) / scale >= SMALLEST_PAGE.height - 0.5;
  return [...SCALES].reverse().find((scale) => scale <= chosen && scale >= 100 && roomFor(scale)) ?? 100;
}
