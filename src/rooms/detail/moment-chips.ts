/**
 * Saved moments (library/moments.ts) as pills: "▶ S2 · E1 · 31:20" playing from there, and × removing it
 * (Undo in the toast). On a title's page and in My Library → Moments.
 */
import type { RoomContext } from '../../app/router';
import { loadMeta } from '../../catalog/service';
import type { Title } from '../../catalog/titles';
import { icon } from '../../components/icons';
import { withContextMenu } from '../../components/menu';
import { beginEditing, createTextField } from '../../components/text-field';
import { toast } from '../../components/toast';
import { t } from '../../i18n';
import { h } from '../../lib/dom';
import { libraryEntries } from '../../library/library';
import { MAX_NOTE, nameMoment, removeMoment, saveMoment, type Moment } from '../../library/moments';
import { watchRecord } from '../../library/watch';
import { formatTime } from '../player/format';
import { pageLeft } from './page-left';
import { playTitle } from './streams';

/** "S2 · E1 · 31:20", or a film's "31:20". */
export function momentLabel(moment: Moment): string {
  const time = formatTime(moment.at);
  return moment.season !== undefined && moment.episode !== undefined ? `${t('titles.common.episode-code', { season: moment.season, episode: moment.episode })} · ${time}` : time;
}

/** Plays `title` (with its episodes) from the moment; false when the show no longer lists that episode. */
export function playMoment(title: Title, moment: Moment, ctx: RoomContext): boolean {
  const episode = moment.season !== undefined ? title.seasons?.find((s) => s.number === moment.season)?.episodes.find((e) => e.number === moment.episode) : undefined;
  if (moment.season !== undefined && (!episode || episode.airs)) return false;
  void playTitle(title, { ...(episode && moment.season !== undefined ? { episode: { season: moment.season, episode } } : {}), ctx, start: moment.at });
  return true;
}

/** A moment's title as My Library or watch history keeps it (with its poster and rating), or what the moment saved. */
export function momentTitle(moment: { titleId: string; name?: string | undefined; type?: string | undefined; season?: number | undefined }): Title {
  const kept = watchRecord(moment.titleId)?.title ?? libraryEntries().find((e) => e.title.id === moment.titleId)?.title;
  return kept ?? { id: moment.titleId, type: moment.type ?? (moment.season === undefined ? 'movie' : 'series'), name: moment.name || moment.titleId, genres: [], origins: [] };
}

/** Plays a moment from away from its title's page: from the title's full details (a show's episodes), else opens the page. */
export async function playMomentOf(title: Title, moment: Moment, ctx: RoomContext, openDetail: (title: Title) => void): Promise<void> {
  const left = pageLeft();
  const full = await loadMeta(title.type, title.id).catch(() => null);
  if (left()) return;
  if (!full || !playMoment(full, moment, ctx)) openDetail(title);
}

/**
 * One moment's pill; `focusKey` keeps its two buttons' focus ids apart from another title's, `hint` (its episode's
 * name) shows on hover. Its menu (right-click, or the Menu key) names it, or removes it.
 */
export function momentChip(moment: Moment, play: () => void, focusKey = '', hint?: string): HTMLElement {
  const id = `${focusKey}${moment.season ?? 'm'}-${moment.episode ?? 0}-${moment.at}`;
  const label = momentLabel(moment);
  const named = moment.note ? `${label} · ${moment.note}` : label;
  const playButton = h(
    'button',
    { class: 'moment-play', 'data-focus-id': `moment-${id}`, 'aria-label': t('watching.moments.play', { time: named }) },
    icon('play', { filled: true }),
    h('span', {}, label),
    moment.note ? h('span', { class: 'moment-note', dir: 'auto' }, moment.note) : '',
  );
  if (hint) playButton.title = moment.note ? `${hint} · ${moment.note}` : hint;
  playButton.addEventListener('click', play);
  const removeIt = () => {
    void removeMoment(moment).then(() => toast(t('watching.moments.removed'), { action: { label: t('pages.undo'), run: () => void saveMoment(moment) } }));
  };
  const remove = h('button', { class: 'moment-remove', title: t('watching.moments.remove'), 'aria-label': t('watching.moments.remove'), 'data-focus-id': `moment-remove-${id}` }, icon('close'));
  remove.addEventListener('click', removeIt);
  const chip = h('span', { class: 'moment-chip' }, playButton, remove);

  /** A field in place of the pill: Enter names the moment (the list redraws), Escape or leaving it puts the pill back. */
  function startNaming(): void {
    let done = false;
    const field = createTextField({
      label: t('watching.moments.name-label'),
      placeholder: t('watching.moments.name-label'),
      className: 'moment-name-field',
      onSubmit: (text) => {
        done = true;
        void nameMoment(moment, text);
      },
    });
    field.value = moment.note ?? '';
    field.maxLength = MAX_NOTE;
    // The play button's focus id: once named, the list redraws with focus back on it.
    field.dataset.focusId = `moment-${id}`;
    const back = () => {
      if (done || !field.isConnected) return;
      done = true;
      field.replaceWith(chip);
      playButton.focus({ preventScroll: true });
    };
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.isComposing) back();
    });
    field.addEventListener('blur', back);
    chip.replaceWith(field);
    beginEditing(field);
  }

  return withContextMenu(chip, () => [
    { label: t(moment.note ? 'watching.moments.rename' : 'watching.moments.name'), action: startNaming },
    { label: t('watching.moments.remove'), action: removeIt },
  ]);
}
