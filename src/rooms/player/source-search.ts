/**
 * What Play shows while it finds a source: the title over its artwork and,
 * below it, every stream addon in the person's order, each with a ring while
 * it's being asked, then a tick and how many sources it had, "no results", or
 * a cross if it failed. A bar fills as they answer. Rows never move, so the
 * one being read stays put. It closes when the player opens (whose loading
 * screen then says which addon the video comes from), and Cancel stops the
 * search.
 *
 * streams.ts reports the round as it goes (`SearchWatch`); nothing here
 * changes what's found or how it's ranked.
 */
import type { AddonOrigin, AggregateEvent, Stream } from '../../addons/types';
import { onBack } from '../../app/back';
import type { Title } from '../../catalog/titles';
import { artImage } from '../../components/cards';
import { quipLine } from '../../components/fun-lines';
import { icon } from '../../components/icons';
import { titleHeading } from '../../components/title-logo';
import { t, tn } from '../../i18n';
import { episodeLine } from './format';
import { h } from '../../lib/dom';
import type { EpisodeRef } from '../detail/title-actions';
import { motionReduced } from './grayscale-pause';
import { searchRows, sourcesFrom, type AddonState } from './search-list';
import './source-search.css';
import { pushLayer } from '../../components/layers';

/** How Play's search reports each addon (see rankedSources in detail/streams.ts). */
export interface SearchWatch {
  /** The addons being asked, in the person's order. */
  addons(list: readonly AddonOrigin[]): void;
  event(event: AggregateEvent<Stream>): void;
}

export function showSourceSearch(title: Title, episode: EpisodeRef | undefined) {
  const controller = new AbortController();
  let addons: AddonOrigin[] = [];
  const answered = new Map<string, AddonState>();
  let done = false;
  // Play (or the card) that started the search: focus goes back there when it closes, so it's what Back from the player finds again.
  const returnFocus = document.activeElement;

  const list = h('ol', { class: 'find-list' });
  const bar = h('div', { class: 'find-bar', 'aria-hidden': 'true' });
  const status = h('p', { class: 'find-status', role: 'status' }, t('playerplus.search.finding'));
  const cancel = h('button', { class: 'button glass small find-cancel' }, t('player.next-up.cancel'));
  const name = titleHeading('span', 'find-title', title);
  const element = h(
    'div',
    { class: 'source-search', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('playerplus.search.label', { name: title.name }) },
    title.background ? artImage(title.background, 'find-art', true) : '',
    h('div', { class: 'find-shade', 'aria-hidden': 'true' }),
    h(
      'div',
      { class: 'find-card' },
      h('div', { class: 'find-heading' }, name, episode ? h('span', { class: 'find-episode' }, episodeLine(episode.season, episode.episode.number, episode.episode.title)) : ''),
      h('div', { class: 'find-panel' }, bar, list, h('div', { class: 'find-foot' }, status, cancel)),
      quipLine('find-quip'),
    ),
  );
  element.classList.toggle('still', motionReduced());

  /** Each addon's row, kept from one draw to the next so only what changed redraws (and a tick pops once). */
  const rowFor = new Map<string, { li: HTMLElement; state: string; count: number }>();

  function rowElement(row: AddonState): HTMLElement {
    const mark =
      row.state === 'asking'
        ? h('span', { class: 'find-ring', 'aria-hidden': 'true' })
        : h('span', { class: `find-mark ${row.state}`, 'aria-hidden': 'true' }, icon(row.state === 'failed' ? 'close' : row.state === 'empty' ? 'more' : 'check'));
    const note =
      row.state === 'asking' ? t('playerplus.search.asking') : row.state === 'found' ? tn('playerplus.search.sources', row.count) : row.state === 'empty' ? t('playerplus.search.none') : t('playerplus.search.failed');
    return h('li', { class: `find-row ${row.state}` }, mark, h('span', { class: 'find-name', dir: 'auto' }, row.name || t('player.source.unnamed')), h('span', { class: 'find-note' }, note));
  }

  function draw(): void {
    const rows = searchRows(addons, answered);
    list.replaceChildren(
      ...rows.map((row) => {
        const count = row.state === 'found' ? row.count : 0;
        const kept = rowFor.get(row.key);
        if (kept && kept.state === row.state && kept.count === count) return kept.li;
        const li = rowElement(row);
        rowFor.set(row.key, { li, state: row.state, count });
        return li;
      }),
    );
    element.classList.toggle('many', rows.length > 6);
    // Before the addons are known the panel is just its status line.
    element.classList.toggle('waiting', !rows.length);
    bar.replaceChildren(...rows.map((row) => h('span', { class: `find-segment ${row.state}` })));
    const found = [...answered.values()].reduce((sum, a) => sum + (a.state === 'found' ? a.count : 0), 0);
    status.textContent = !addons.length ? t('playerplus.search.finding') : tn('playerplus.search.progress', answered.size, { total: String(addons.length), found: String(found) });
  }

  const stopBack = onBack(() => controller.abort());
  cancel.addEventListener('click', () => controller.abort());
  // Cancel is the only control, so Tab stays on it rather than reaching the page behind.
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    event.preventDefault();
    cancel.focus({ preventScroll: true });
  });
  controller.signal.addEventListener('abort', () => close(), { once: true });
  // A layer like a dialog: the app behind is inert, so the arrow keys and Enter can't reach Play, cards or "More
  // like this" under it, and a page change (which closes layers) cancels the search rather than leaving it up.
  let removeLayer = (): void => {};

  function close(): void {
    if (done) return;
    done = true;
    stopBack();
    removeLayer();
    if (element.contains(document.activeElement) && returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    element.classList.add('leaving');
    window.setTimeout(() => element.remove(), motionReduced() ? 0 : 180);
  }

  document.body.append(element);
  removeLayer = pushLayer(element, () => controller.abort());
  draw();
  cancel.focus({ preventScroll: true });

  const watch: SearchWatch = {
    addons(list) {
      addons = [...list];
      if (!done) draw();
    },
    event(event) {
      if (event.type === 'done') return;
      const { key, name: addonName } = event.origin;
      const count = event.type === 'partial' ? sourcesFrom(event) : 0;
      answered.set(key, event.type === 'error' ? { key, name: addonName, state: 'failed' } : count ? { key, name: addonName, state: 'found', count } : { key, name: addonName, state: 'empty' });
      if (!done) draw();
    },
  };

  return {
    signal: controller.signal,
    watch,
    /** Cancel was pressed (or Esc / Back), or `cancel` was called. */
    cancelled: () => controller.signal.aborted,
    /** Stops looking, as Cancel does (a newer search took over). */
    cancel: () => controller.abort(),
    /** Closes it; call before opening the player, so the player's Back returns to what started the search rather than Cancel. */
    close,
  };
}
