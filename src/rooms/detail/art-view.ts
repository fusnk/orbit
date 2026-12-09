import { onBack } from '../../app/back';
import { icon } from '../../components/icons';
import { t } from '../../i18n';
import { h } from '../../lib/dom';
import { SHOWN_VIEW } from '../../lib/shown';

/**
 * The ⤢ button on a title's banner: the artwork alone, filling the window, with the title small in
 * the corner. Back, Esc or a click anywhere brings the page back.
 */
export function artViewButton(hero: HTMLElement, caption: () => { name: string; line: string }): HTMLElement {
  const label = t('titles.detail.art-view');
  const button = h('button', { class: 'button glass icon-only art-view-button', title: label, 'aria-label': label, 'data-focus-id': 'art-view' }, icon('fullscreen'));
  button.addEventListener('click', () => open(hero, button, caption()));
  return button;
}

/**
 * On the view the art fills while it's open (detail.css hides the rest of it). Its own class, not the router's
 * `view-shown`: a rule keyed to that made every page change restyle every element of every page kept in the outlet.
 */
const ART_VIEW_HOST = 'art-view-host';

function open(hero: HTMLElement, opener: HTMLElement, caption: { name: string; line: string }): void {
  const exit = h('button', { class: 'art-view-exit' }, icon('close'), t('player.controls.close'), h('kbd', {}, 'Esc'));
  const bar = h('div', { class: 'art-view-caption', 'aria-hidden': 'true' }, h('strong', {}, caption.name), caption.line ? h('span', {}, caption.line) : '');
  hero.classList.add('art-view');
  document.documentElement.classList.add('art-view-open');
  // The page around the art hides (detail.css), on this view only.
  const view = hero.closest<HTMLElement>(`.${SHOWN_VIEW}`);
  view?.classList.add(ART_VIEW_HOST);
  hero.append(bar, exit);
  exit.focus({ preventScroll: true });

  // The page can change under it: a redraw of the banner (details arriving) took the Close button and the
  // caption with it, and leaving the page (a shortcut, the palette) left the menu bar hidden for good.
  const watch = new MutationObserver(() => {
    if (!hero.isConnected || (view && !(view.isConnected && view.classList.contains(SHOWN_VIEW)))) return close();
    if (bar.isConnected && exit.isConnected) return;
    const refocus = !document.activeElement || document.activeElement === document.body;
    hero.append(bar, exit);
    if (refocus) exit.focus({ preventScroll: true });
  });
  watch.observe(hero, { childList: true });
  if (view) watch.observe(view, { attributes: true, attributeFilter: ['class'] });
  if (view?.parentElement) watch.observe(view.parentElement, { childList: true });

  let closed = false;
  function close(): void {
    if (closed) return;
    closed = true;
    watch.disconnect();
    removeBack();
    hero.removeEventListener('click', onClick);
    bar.remove();
    exit.remove();
    hero.classList.remove('art-view');
    document.documentElement.classList.remove('art-view-open');
    view?.classList.remove(ART_VIEW_HOST);
    // Not when it closed because another page took over: focus stays there.
    if (opener.isConnected && (!view || view.classList.contains(SHOWN_VIEW))) opener.focus({ preventScroll: true });
  }
  const removeBack = onBack(close);
  // Not the click that opened it, still on its way up through the banner.
  const onClick = (event: MouseEvent) => {
    if (!opener.contains(event.target as Node)) close();
  };
  hero.addEventListener('click', onClick);
}
