import { plainBackdrop } from '../catalog/extras';
import type { Title } from '../catalog/titles';
import { fullSizeArt } from '../lib/full-size-art';

/**
 * An addon's backdrop often has the title painted in, and a banner sets the title's own logo or name over it: it
 * read twice (The Body's ghost title under its logo, Crimson's giant pink "body" behind the greeting). TMDB's
 * backdrop with no words takes `img`'s place once known, swapped in decoded so it never goes blank; not if
 * `stillWanted` says the banner has moved on meanwhile.
 */
export function preferPlainBackdrop(img: HTMLImageElement, title: Title, wide: boolean, stillWanted: () => boolean = () => true): void {
  if (!title.background) return;
  void plainBackdrop(title)
    .then((plain) => {
      if (!plain || plain === title.background || !stillWanted()) return;
      const src = wide ? fullSizeArt(plain) : plain;
      const next = new Image();
      next.src = src;
      return next.decode().then(() => {
        if (stillWanted()) img.src = src;
      });
    })
    .catch(() => undefined);
}
