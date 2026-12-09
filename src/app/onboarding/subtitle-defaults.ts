/**
 * Subtitle settings a first-run setup leaves (flow.ts). Apart from state.ts, which setup's lighter checks
 * load without the player's language lists.
 */
import { language } from '../../i18n';
import { settings } from '../../lib/ipc';
import { keyForCode, LANGUAGE_SETTINGS } from '../../rooms/player/preferred-language';

/**
 * A new install's subtitles: in Orbit's language, and only forced ones (signs, lines in another language)
 * when the audio is in it already. Left to the file, a release that marks another language's subtitles as
 * its default played an English film with Portuguese ones. Older installs keep what they had; a choice
 * already saved stays.
 */
export async function seedSubtitleDefaults(): Promise<void> {
  const [subtitles, forced] = await Promise.all([settings.get(LANGUAGE_SETTINGS.subtitle), settings.get(LANGUAGE_SETTINGS.forcedOnly)]);
  const key = keyForCode(language());
  await Promise.all([
    subtitles === null && key ? settings.set(LANGUAGE_SETTINGS.subtitle, [key]) : undefined,
    forced === null ? settings.set(LANGUAGE_SETTINGS.forcedOnly, true) : undefined,
  ]);
}
