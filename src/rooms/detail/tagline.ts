/** TMDB's tagline on a title page, under the name (Settings → Accounts & Services → TMDB → Show taglines). */
import type { TitleExtras } from '../../catalog/extras';
import { h } from '../../lib/dom';
import { appearance } from '../../theme/appearance';

/** The tagline's line ("The key to the future lies in the past."), or nothing when TMDB has none, hasn't answered yet, or taglines are off. */
export function taglineLine(extras: Pick<TitleExtras, 'tagline'> | null | undefined): HTMLElement | '' {
  const tagline = extras?.tagline?.trim();
  return tagline && appearance().taglines ? h('p', { class: 'detail-tagline' }, tagline) : '';
}
