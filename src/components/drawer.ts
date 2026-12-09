import { onBack } from '../app/back';
import { windowCaption } from '../app/titlebar';
import { h } from '../lib/dom';
import { pushLayer } from './layers';

/**
 * Opens a modal side drawer. It's a modal layer: the rest of the app is made
 * `inert` while it's open, which removes it from Tab order, clicks, and
 * spatial navigation in one step. Back (Escape / mouse back), the scrim,
 * `close()`, or the page changing dismisses it and focus returns to where it was.
 */
export function openDrawer(content: HTMLElement, label: string, onClose?: () => void): () => void {
  const returnFocus = document.activeElement;
  const scrim = h('div', { class: 'scrim' });
  const panel = h('aside', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, content);

  // The window's buttons stay in reach: the app (and its title bar) is inert under the drawer and the scrim
  // covers it, and the drawer's top end sat over minimize, maximize and close. A working set goes where the
  // title bar's are, above the scrim, and the drawer starts below them.
  const barCaption = () => document.querySelector('#app > .titlebar .caption');
  const own = () => barCaption()?.getBoundingClientRect();
  const first = own();
  const caption = first && first.width && first.height ? windowCaption() : '';
  // Placed over the title bar's, again whenever the window changes size (its own maximize button, a snap).
  const place = () => {
    const shown = own();
    if (!caption || !shown?.width) return;
    const end = getComputedStyle(document.documentElement).direction === 'rtl' ? shown.left : innerWidth - shown.right;
    caption.style.setProperty('--end', `${end}px`);
    caption.style.setProperty('--y', `${shown.top}px`);
    // The bar's gap between its buttons and its room before them, which a narrow window tightens (arc-bar.css lays
    // the copy out the same way, so its box is the bar's).
    const bar = getComputedStyle(barCaption()!);
    caption.style.setProperty('--bar-caption-gap', bar.columnGap);
    caption.style.setProperty('--bar-caption-pad', bar.paddingInlineStart);
    // Only buttons along the window's top are in the drawer's way.
    panel.style.setProperty('--drawer-top', shown.top < shown.height ? `${shown.bottom}px` : '0px');
  };
  if (caption) {
    caption.classList.add('drawer-caption');
    place();
    window.addEventListener('resize', place);
  }

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    removeBack();
    removeLayer();
    window.removeEventListener('resize', place);
    // Still on screen while it slides away; nothing in it should take focus or clicks.
    panel.inert = true;
    onClose?.();
    panel.classList.remove('open');
    scrim.classList.remove('open');
    if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    const remove = () => {
      panel.remove();
      scrim.remove();
      if (caption) caption.remove();
    };
    panel.addEventListener('transitionend', remove, { once: true });
    setTimeout(remove, 500); // in case no transition runs (reduced motion)
  };
  const removeBack = onBack(close);

  scrim.addEventListener('click', close);
  document.body.append(scrim, panel, ...(caption ? [caption] : []));
  const removeLayer = pushLayer(panel, close);
  requestAnimationFrame(() => {
    panel.classList.add('open');
    scrim.classList.add('open');
  });
  (panel.querySelector<HTMLElement>('[data-autofocus]') ?? panel.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
  return close;
}
