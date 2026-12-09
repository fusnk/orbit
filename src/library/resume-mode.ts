/**
 * Settings → Playback → Resume, kept at hand for the labels that say where Play starts ("Continue at 42:10"):
 * with "Start over" the player starts from the beginning, so they say "Play" (the player and Play's own prompt
 * read the setting themselves).
 */
import { SETTING_SAVED, settings } from '../lib/ipc';

/** The Resume setting's key (`PLAYBACK_SETTINGS.resume` in rooms/player/next-up.ts). */
export const RESUME_KEY = 'playback.resume';

let startOver = false;

/** Whether Play starts from the beginning, whatever was watched (Resume set to "Start over"). */
export const startsOver = (): boolean => startOver;

/** Reads the setting; call once at startup (it's read again whenever it's saved). */
export async function loadResumeMode(): Promise<void> {
  startOver = (await settings.get(RESUME_KEY).catch(() => null)) === 'start-over';
}

// (Tests run without a page.)
if (typeof document !== 'undefined') {
  document.addEventListener(SETTING_SAVED, (event) => {
    if ((event as CustomEvent<string>).detail === RESUME_KEY) void loadResumeMode();
  });
}
