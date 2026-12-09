/**
 * "Can't decide?" on Home: one press picks something from the titles saved to My Library and not started yet,
 * the Orbit mark spinning while it does. The pick is a button to its title page. Only with two or more such
 * titles (a pick from one isn't a pick); it follows the library and what's started as they change.
 */
import { t } from '../../i18n';
import type { Title } from '../../catalog/titles';
import { brandMark } from '../../app/titlebar';
import { onBlockedChange } from '../../catalog/blocked';
import { shownNow } from '../../catalog/parental';
import { h } from '../../lib/dom';
import { libraryEntries, onLibraryChange } from '../../library/library';
import { lastWatchedAt, onWatchChange } from '../../library/watch';
import { reducedMotion } from '../../theme/appearance';

/** The saved titles not started yet, newest saved first. */
export function spinPool(entries: readonly { title: Title; addedAt: number }[], started: (id: string) => boolean): Title[] {
  return [...entries]
    .filter((entry) => !started(entry.title.id))
    .sort((a, b) => b.addedAt - a.addedAt)
    .map((entry) => entry.title);
}

/** Another title than the last pick (a spin that lands on the same one looks broken); `random` is in [0, 1). */
export function spinPick(pool: readonly Title[], lastId: string | null, random: number): Title | null {
  const others = pool.filter((title) => title.id !== lastId);
  const from = others.length ? others : pool;
  return from[Math.min(from.length - 1, Math.floor(random * from.length))] ?? null;
}

/** A spin's turn: two whole turns and a bit, so it lands somewhere new. */
const SPIN_DEGREES = 720;
const SPIN_MS = 1100;

export function createSpinCard(openDetail: (title: Title) => void): HTMLElement {
  const mark = brandMark('home-spin-mark');
  const name = h('button', { class: 'home-spin-name', hidden: true });
  const prompt = h('span', { class: 'home-spin-prompt' }, t('browse.home.spin.prompt'));
  const result = h('span', { class: 'home-spin-result', 'aria-live': 'polite' }, prompt, name);
  const spin = h('button', { class: 'button primary home-spin-button' }, t('browse.home.spin.button'));
  const card = h(
    'section',
    { class: 'home-spin', 'aria-label': t('browse.home.spin.kicker'), hidden: true },
    h('span', { class: 'home-spin-ring', 'aria-hidden': 'true' }, mark),
    h('div', { class: 'home-spin-text' }, h('span', { class: 'home-spin-kicker' }, t('browse.home.spin.kicker')), result, spin),
  );

  let picked: Title | null = null;
  let turned = 0;
  let landing = 0;
  // As My Library shows them: no blocked title, none over a Kids limit (the card is checked again once a rating
  // being looked up comes in).
  const pool = () => spinPool(shownNow(libraryEntries(), (entry) => entry.title, refresh), (id) => lastWatchedAt(id) > 0);
  const refresh = () => {
    const titles = pool();
    card.hidden = titles.length < 2;
    // A pick that was started or removed meanwhile goes back to the prompt.
    if (picked && !titles.some((title) => title.id === picked!.id)) show(null);
  };
  const show = (title: Title | null) => {
    picked = title;
    prompt.hidden = !!title;
    name.hidden = !title;
    name.textContent = title?.name ?? '';
    spin.textContent = title ? t('browse.home.spin.again') : t('browse.home.spin.button');
  };

  name.addEventListener('click', () => picked && openDetail(picked));
  spin.addEventListener('click', () => {
    const next = spinPick(pool(), picked?.id ?? null, Math.random());
    if (!next) return;
    window.clearTimeout(landing);
    if (reducedMotion()) return show(next);
    turned += SPIN_DEGREES + Math.floor(Math.random() * 360);
    mark.style.transform = `rotate(${turned}deg)`;
    card.classList.add('spinning');
    // The name changes as the mark slows, not before it starts.
    landing = window.setTimeout(() => {
      card.classList.remove('spinning');
      show(next);
    }, SPIN_MS * 0.55);
  });

  onLibraryChange(refresh);
  // Started titles leave the pool: watching one is a watch change, not a library one.
  onWatchChange(refresh);
  onBlockedChange(refresh);
  refresh();
  return card;
}
