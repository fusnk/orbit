/**
 * Pause screen: a few seconds into a pause with no input, the controls give way
 * to what's playing, set like a film's title card over the dimmed picture: a
 * small tracked line (You're watching · S4 · E3, and whether it's a finale), the
 * title's logo (or its name in the serif display face), the episode's name in
 * italics, its summary, the rating with its logo, age rating and genres, and
 * along the foot a slim timeline with where you are, the length, the time left
 * and when it ends (allowing for the speed). Any input brings the controls back.
 */
import { loadMeta } from '../../catalog/service';
import { genreLine, type Title } from '../../catalog/titles';
import { locale, t } from '../../i18n';
import { h } from '../../lib/dom';
import { isFavouriteEpisode } from '../../library/favourite-episodes';
import { icon } from '../../components/icons';
import { ageRatingSlot } from '../../components/age-rating';
import { ratingBadge } from '../../components/rating-badge';
import { titleHeading } from '../../components/title-logo';
import type { EpisodeRef } from '../detail/title-actions';
import { FINALE_LABEL, finales } from '../detail/finales';
import { formatTime } from './format';
import { clockTime, finishTime } from './time-readout';
import './pause-info.css';

const DELAY_MS = 5000;

export interface PauseInfoHost {
  /** Swaps the controls for the pause screen, or back. */
  setShown(on: boolean): void;
  /** False while something else needs the screen (a panel, an error, the loading screen). */
  canShow(): boolean;
  /** `speed`: as mpv reports it, for when it ends. `position` and `duration` in seconds, when known. */
  current(): { title: Title; episode?: EpisodeRef | undefined; secondsLeft: number | null; speed: number; position?: number | null; duration?: number | null };
}

export function createPauseInfo(host: PauseInfoHost) {
  const element = h('div', { class: 'pause-info', 'aria-hidden': 'true' });
  let timer: number | undefined;

  function show(): void {
    if (!host.canShow()) return;
    const { title, episode, secondsLeft, speed, position, duration } = host.current();
    const summary = episode?.episode.overview ?? title.description;
    const remaining = secondsLeft !== null && secondsLeft > 0 ? secondsLeft : 0;
    const left = remaining ? t('player.pause.left', { minutes: Math.max(1, Math.round(remaining / 60)) }) : '';
    const ends = remaining ? t('pstream.pause.ends', { time: clockTime(finishTime(Date.now(), 0, remaining, speed), locale()) }) : '';
    const genres = genreLine(title);
    const mark = titleHeading('span', 'pause-info-title', title);
    const about = h('p', { class: 'pause-info-summary', hidden: !summary }, summary ?? '');
    // A finale says so in the line above the name (as its row on the title's page does).
    const finale = episode ? finales(title).get(`${episode.season}:${episode.episode.number}`) : undefined;
    const code = episode ? t('player.episode.short', { season: String(episode.season), episode: String(episode.episode.number) }) : '';
    const name = episode?.episode.title.trim() ?? '';
    // A favourite episode says so (the heart itself is on the controls).
    const favourite = episode && isFavouriteEpisode(title.id, episode.season, episode.episode.number) ? icon('heart', { filled: true }) : '';
    element.replaceChildren(
      h(
        'div',
        { class: 'pause-info-body' },
        h(
          'span',
          { class: 'pause-info-eyebrow' },
          h('span', {}, t('player.pause.watching')),
          code ? h('span', { class: 'pause-info-code' }, code) : '',
          finale ? h('span', { class: 'pause-info-finale' }, t(FINALE_LABEL[finale])) : '',
        ),
        mark,
        name ? h('span', { class: 'pause-info-episode', dir: 'auto' }, name, favourite) : favourite ? h('span', { class: 'pause-info-episode' }, code, favourite) : '',
        about,
        h('span', { class: 'pause-info-line' }, title.rating ? ratingBadge('imdb', title.rating) : '', ageRatingSlot(title), genres ? h('span', { class: 'pause-info-genres' }, genres) : ''),
      ),
      timeline(position ?? null, duration ?? null, [left, ends].filter(Boolean).join(' · ')),
    );
    host.setShown(true);
    // A title opened from a list (Search, a row) may lack its summary: the full details have it (cached).
    if (summary || episode || !/^tt\d+$/.test(title.id)) return;
    void loadMeta(title.type, title.id)
      .then((full) => {
        if (!full || !mark.isConnected) return;
        if (full.description) {
          about.textContent = full.description;
          about.hidden = false;
        }
      })
      .catch(() => {});
  }

  function hide(): void {
    window.clearTimeout(timer);
    host.setShown(false);
  }

  return {
    element,
    /** Paused: show the screen if nothing happens for a few seconds. */
    arm(): void {
      hide();
      timer = window.setTimeout(show, DELAY_MS);
    },
    hide,
    /** Input while paused: back to the controls, and wait again. */
    wake(paused: boolean): void {
      hide();
      if (paused) timer = window.setTimeout(show, DELAY_MS);
    },
  };
}

/** Where you are along the foot of the screen: 31:30 ━━━━━━──── 52:00, then the time left and when it ends. */
function timeline(position: number | null, duration: number | null, rest: string): HTMLElement | '' {
  if (position === null || !duration || duration <= 0) return rest ? h('div', { class: 'pause-info-timeline' }, h('span', { class: 'pause-info-rest' }, rest)) : '';
  const fraction = Math.min(1, Math.max(0, position / duration));
  return h(
    'div',
    { class: 'pause-info-timeline' },
    h('span', { class: 'pause-info-time' }, formatTime(position)),
    h('span', { class: 'pause-info-track', style: `--pause-progress: ${fraction}` }),
    h('span', { class: 'pause-info-time' }, formatTime(duration)),
    rest ? h('span', { class: 'pause-info-rest' }, rest) : '',
  );
}
