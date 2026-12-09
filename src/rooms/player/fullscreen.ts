/**
 * Whether closing the player takes the window out of full screen (`now`): only a full screen
 * the player went into, and not with Settings → Playback → Stay in full screen on (`keep`). A
 * window already in full screen when the player opened (`before`: Settings → General → Open as
 * full screen, or kept from the last player) stays that way, as it was before the video.
 */
export function leavesFullscreen({ now, before, keep }: { now: boolean; before: boolean; keep: boolean }): boolean {
  return now && !before && !keep;
}

/**
 * Whether the player's top bar moves the window (the Tauri drag region). Only a window that's
 * neither in full screen nor maximized: neither can be dragged out of, and on a maximized one
 * a click near Back with a slight mouse move restored the window instead (as the app's own
 * title bar already avoids).
 */
export function topDragsWindow({ fullscreen, maximized }: { fullscreen: boolean; maximized: boolean }): boolean {
  return !fullscreen && !maximized;
}

/**
 * Whether the window goes back into full screen as picture in picture ends: when it was in full
 * screen as picture in picture began (`wasFullscreen`). On closing the player from picture in
 * picture, only as closing from full screen would have left it (see `leavesFullscreen`): one the
 * window was in before the video, or with Stay in full screen on.
 */
export function backToFullscreen({ wasFullscreen, closing, before, keep }: { wasFullscreen: boolean; closing: boolean; before: boolean; keep: boolean }): boolean {
  return wasFullscreen && (!closing || !leavesFullscreen({ now: true, before, keep }));
}
