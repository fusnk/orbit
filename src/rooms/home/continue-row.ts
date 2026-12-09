/**
 * Home's Continue Watching rail, drawn once the profile's content limit has
 * had a moment to decide its cards (as the other rows are).
 */
import { settleCards, shownNow } from '../../catalog/parental';
import { rail } from '../../components/cards';
import { h } from '../../lib/dom';
import { toast } from '../../components/toast';
import { t } from '../../i18n';
import { hiddenFromContinue, showHiddenContinue } from '../../library/watch';
import type { Title } from '../../catalog/titles';

/**
 * The rail, or null with nothing to show. When the limit has kept nothing
 * yet (ratings slow or unreachable; `cards` are the entries' cards, in
 * order), `redraw` runs once those lookups end or may be retried, as the
 * lists do (`shownNow`): the limit only shows a card again while it's on the
 * page, so a row drawn empty stayed empty until the next watch.
 */
export async function continueRail(entries: readonly Title[], cards: HTMLElement[], redraw: () => void): Promise<HTMLElement | null> {
  const kept = await settleCards(cards);
  if (kept.length) return withShowHidden(rail({ title: t('browse.home.continue-watching'), cards: kept, variant: 'continue' }));
  if (entries.length) shownNow(entries, (title) => title, redraw);
  // Every card hidden for now: just the heading and "Show hidden", so there's a way to bring them back.
  return hiddenFromContinue() ? withShowHidden(rail({ title: t('browse.home.continue-watching'), cards: [], variant: 'continue' }), true) : null;
}

/**
 * Adds "Show hidden" to a Continue Watching rail's heading while cards are hidden for now
 * ("Hide for now" in a card's menu). Nothing names what's hidden, so it can stay up while
 * sharing the screen. A rail with no cards keeps only its heading.
 */
export function withShowHidden(section: HTMLElement, empty = false): HTMLElement {
  if (!hiddenFromContinue()) return section;
  const button = h('button', { class: 'see-all', 'data-nav-axis': 'horizontal' }, t('titles.actions.show-hidden-continue'));
  button.addEventListener('click', () => {
    const undo = showHiddenContinue();
    toast(t('titles.actions.shown-continue'), { action: { label: t('pages.undo'), run: undo } });
  });
  section.querySelector('.rail-controls')?.prepend(button);
  if (empty) {
    for (const part of section.querySelectorAll<HTMLElement>('.rail-track, .rail-arrows')) part.hidden = true;
  }
  return section;
}
