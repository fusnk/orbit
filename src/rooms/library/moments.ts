/**
 * My Library → Moments: the scenes saved with B in the player (library/moments.ts), by title, the one saved
 * from most recently first. A pill plays from its moment; the title's name opens its page.
 */
import type { RoomContext } from '../../app/router';
import { offeredNow, shownNow } from '../../catalog/parental';
import type { Title } from '../../catalog/titles';
import { icon } from '../../components/icons';
import { t } from '../../i18n';
import { h } from '../../lib/dom';
import { firstKey } from '../../lib/keymap';
import { allMoments, groupByTitle } from '../../library/moments';
import { momentChip, momentTitle, playMomentOf } from '../detail/moment-chips';

/** How many moments the tab lists: not those of titles the content limit blocks, as Favourite episodes counts. */
export const momentsCount = (): number =>
  groupByTitle(allMoments())
    .filter((g) => offeredNow(momentTitle(g)) !== 'blocked')
    .reduce((sum, g) => sum + g.moments.length, 0);

export function momentsSection(ctx: RoomContext, actions: { openDetail(title: Title): void; redraw(): void }): HTMLElement {
  // Only titles the profile's content limit allows, as Favourite episodes lists them.
  const groups = shownNow(
    groupByTitle(allMoments()).map((g) => ({ ...g, title: momentTitle(g) })),
    (g) => g.title,
    actions.redraw,
  );

  // None left (the last one removed with the tab open): how to save one, as Favourites says how to add one.
  if (!groups.length) {
    return h('section', { class: 'library-section' }, h('div', { class: 'library-empty' }, h('span', { class: 'library-empty-title' }, t('watching.moments.tab')), h('p', { class: 'muted' }, t('watching.moments.empty', { key: firstKey('player.moment') ?? 'B' }))));
  }

  return h(
    'section',
    { class: 'library-section fav-episodes library-moments' },
    h('h2', { class: 'library-heading' }, t('watching.moments.title')),
    ...groups.map(({ title, moments }) => {
      const open = h('button', { class: 'fav-episodes-show', 'data-focus-id': `moments-title:${title.id}` }, title.name, icon('chevronRight'));
      open.addEventListener('click', () => actions.openDetail(title));
      return h(
        'section',
        { class: 'fav-episodes-group' },
        h('h3', { class: 'fav-episodes-heading' }, open),
        h('div', { class: 'moment-chips' }, ...moments.map((m) => momentChip(m, () => void playMomentOf(title, m, ctx, actions.openDetail), `${title.id}:`))),
      );
    }),
  );
}
