/**
 * Which view the outlet shows, said on the root, for the page-wide rules that follow it: the title bar floating
 * over a banner, where the offline and update banners go, the outlet's own padding and scrollbar.
 *
 * Those rules asked with `#app:has(> .outlet > .home.view-shown)`, `:root:has(> body > #app > .outlet > .settings)`
 * and the like. Chromium answers a :has() on the root or #app again at every change inside it, and each time
 * restyles everything any :has() rule anywhere styles (every card's labels, scores and badges: ~3,000 elements,
 * 25–60 ms a time), three or four times in each page change. Two attributes say the same at no cost:
 *
 * - `data-view`: the shown view's classes among {@link TOKENS} (`[data-view~='home']`; Discover's view is `home explore`).
 * - `data-view-hero`: its banner slot (`> .hero-slot`), if it has one: `hero` (a banner in it), `empty`, or `loading`.
 */

const TOKENS = ['home', 'explore', 'settings', 'detail', 'showcase', 'panel', 'downloads', 'offline-note'] as const;

let shown: HTMLElement | null = null;
const watch = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => sync());

function heroState(slot: Element | null): string | null {
  if (!slot) return null;
  if (slot.querySelector(':scope > .hero')) return 'hero';
  // As `:empty`: no child elements or text (a comment doesn't count).
  return [...slot.childNodes].every((node) => node.nodeType === 8 /* a comment */) ? 'empty' : 'loading';
}

function set(name: string, value: string | null): void {
  const root = document.documentElement;
  if (value === null) root.removeAttribute(name);
  else if (root.getAttribute(name) !== value) root.setAttribute(name, value);
}

function sync(): void {
  const view = shown;
  set('data-view', view ? TOKENS.filter((token) => view.classList.contains(token)).join(' ') : null);
  set('data-view-hero', view ? heroState(view.querySelector(':scope > .hero-slot')) : null);
}

/** The router's call, as it shows `view` (before anything reads the page's layout). */
export function showView(view: HTMLElement): void {
  if (shown !== view) {
    shown = view;
    watch?.disconnect();
    // Its classes (a title page's layout, Downloads' offline note) and its banner slot's contents can change while it shows.
    watch?.observe(view, { attributes: true, attributeFilter: ['class'] });
    const slot = view.querySelector(':scope > .hero-slot');
    if (slot) watch?.observe(slot, { childList: true });
  }
  sync();
}
