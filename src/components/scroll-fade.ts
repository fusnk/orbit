/**
 * Fades a horizontal scroller's edges where there's more to scroll to, so a
 * row that runs off the page reads as "more this way" instead of being cut
 * off mid-poster. CSSOM classes only (see .scroll-fade in styles.css).
 */
import { VIEW_SHOWN } from '../app/router';
import { isShown } from '../lib/shown';
import { reducedMotion } from '../theme/appearance';

/** Rows that changed while their page was kept hidden (router.ts `keep`): updated when a view shows. */
const missed = new Set<HTMLElement>();
let listening = false;

function missedWhileHidden(el: HTMLElement): void {
  missed.add(el);
  if (listening) return;
  listening = true;
  // VIEW_SHOWN doesn't bubble, but capture still sees it on its way to the view.
  document.addEventListener(
    VIEW_SHOWN,
    () => {
      for (const row of missed) fadeSoon(row);
      missed.clear();
    },
    { capture: true },
  );
}

/** Rows to look at on the next frame. */
const due = new Set<HTMLElement>();

function fadeSoon(el: HTMLElement): void {
  if (!due.size) requestAnimationFrame(fadeDue);
  due.add(el);
}

/**
 * Every row due is measured before any of their fades change: a change between two measurements makes
 * the next one lay the page out again, and after a Look switch that was one whole layout per row on
 * Home (~200 ms with the window frozen).
 */
function fadeDue(): void {
  const rows = [...due];
  due.clear();
  const sizes = rows.map((el) => {
    // In a page kept hidden (router.ts `keep`), measuring the row would lay it out unseen: it's
    // looked at once its page shows. Its size doesn't change there, so nothing else would.
    if (el.isConnected && !isShown(el)) {
      missedWhileHidden(el);
      return null;
    }
    // Out of the page (a kept view while another shows) or hidden, the row measures 0 wide: keep the
    // fades it had. Clearing them here and setting them back on return made every row on a page
    // force its own style and layout pass when the page was shown again (~150 ms on Home).
    // A column (`scrollFade(el, 'y')`) is measured down its height instead.
    if (el.classList.contains('scroll-fade-y')) {
      const height = el.clientHeight;
      return height ? { width: height, scrolled: el.scrollTop, scrollWidth: el.scrollHeight } : null;
    }
    const width = el.clientWidth;
    // Right to left, scrollLeft runs from 0 down to negative values.
    return width ? { width, scrolled: Math.abs(el.scrollLeft), scrollWidth: el.scrollWidth } : null;
  });
  rows.forEach((el, i) => {
    const size = sizes[i];
    if (!size) return;
    el.classList.toggle('more-before', size.scrolled > 4);
    el.classList.toggle('more-after', size.scrolled + size.width < size.scrollWidth - 4);
  });
}

/** Scrolls a row a page toward its end (1) or its start (-1), whichever way the language reads. */
export function scrollRow(el: HTMLElement, dir: 1 | -1): void {
  const rtl = getComputedStyle(el).direction === 'rtl';
  el.scrollBy({ left: dir * (rtl ? -1 : 1) * el.clientWidth * 0.8, behavior: reducedMotion() ? 'auto' : 'smooth' });
}

/** `axis` 'y' fades a column's top and bottom (styles.css .scroll-fade-y) instead of a row's ends. */
export function scrollFade<T extends HTMLElement>(el: T, axis: 'x' | 'y' = 'x'): T {
  const update = () => fadeSoon(el);
  el.classList.add(axis === 'y' ? 'scroll-fade-y' : 'scroll-fade');
  // Arrows from outside the row skip the cards scrolled out of it (spatial.ts). A column says so itself where it wants that.
  if (axis === 'x') el.dataset.navScroller = '';
  el.addEventListener('scroll', update, { passive: true });
  // Cards arrive after the row is drawn, and the window resizes.
  new ResizeObserver(update).observe(el);
  new MutationObserver(update).observe(el, { childList: true });
  update();
  return el;
}
