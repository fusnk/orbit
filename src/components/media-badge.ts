/**
 * One media badge ("4K", "Dolby Vision", "Atmos" …): the badge pack's picture for it if there is one
 * (lib/badge-pack.ts), otherwise Orbit's own text. The picture says the same words to screen readers.
 * Badges already on screen (an open title page or source list) are drawn again when the pack or its pictures
 * change, and those of a page left for another (a title page under Settings) when it's shown again, so none keeps a
 * picture that's gone or misses one that came.
 */
import { VIEW_SHOWN } from '../app/router';
import { BADGE_PACK_CHANGED, badgePicture, type BadgeKey } from '../lib/badge-pack';
import { h } from '../lib/dom';

export function mediaBadge(key: BadgeKey | null | undefined, text: string, className: string): HTMLElement {
  const src = badgePicture(key);
  const marks = { 'data-badge-key': key ?? '', 'data-badge-text': text };
  const words = () => h('span', { class: className, ...marks }, text);
  if (!src) return words();
  const img = h('img', { class: `${className} pack-badge`, src, alt: text, title: text, draggable: 'false', decoding: 'async', ...marks });
  // A picture that won't draw (a bad file) gives way to the words.
  img.addEventListener('error', () => img.replaceWith(words()), { once: true });
  return img;
}

/** Draws again the badges in `root` whose picture isn't the pack's now. */
function redraw(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-badge-key]:not([data-badge-key=""])')) {
    const key = el.dataset.badgeKey as BadgeKey;
    const shown = el instanceof HTMLImageElement ? el.getAttribute('src') : undefined;
    if (shown === badgePicture(key)) continue;
    const className = [...el.classList].filter((c) => c !== 'pack-badge').join(' ');
    el.replaceWith(mediaBadge(key, el.dataset.badgeText ?? '', className));
  }
}

/** Bumped when the pack changes; a page left for another is brought up to date when it's shown. */
let version = 0;
const upToDate = new WeakMap<Element, number>();

// (Not in unit tests run without a page.)
globalThis.document?.addEventListener(BADGE_PACK_CHANGED, () => {
  version++;
  redraw(document);
});
// A page left for another one (a title page while Settings shows) is out of the document then, so it missed the change.
// VIEW_SHOWN doesn't bubble, but capture still sees it on its way to the view.
globalThis.document?.addEventListener(
  VIEW_SHOWN,
  (event) => {
    const view = event.target;
    if (view instanceof Element && upToDate.get(view) !== version) {
      upToDate.set(view, version);
      redraw(view);
    }
  },
  true,
);
