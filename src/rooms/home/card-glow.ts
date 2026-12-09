/**
 * The page's glow follows what's pointed at on Home: resting on a card (or reaching it with the keyboard) tints
 * the ambient wash (styles.css `.ambient`) with that card's artwork, and leaving the rows hands it back to the
 * banner's. A short wait first, so sweeping across a row doesn't flicker through every colour. The hue is read
 * once per picture (lib/art-hue.ts, cached); art without a readable colour leaves the glow as it is.
 */
import { artHue } from '../../lib/art-hue';
import { isShown } from '../../lib/shown';
import { setAmbientHue } from '../../theme/ambient';

const SETTLE_MS = 160;

let held = false;

/** Whether a card has the glow now (the banner's own changes wait meanwhile). */
export const cardGlowHeld = (): boolean => held;

/** The picture a card shows: its artwork, loaded. */
function cardArt(card: Element): string | null {
  const img = card.querySelector<HTMLImageElement>('img.art.loaded');
  return img?.currentSrc || img?.src || null;
}

export function installCardGlow(page: HTMLElement): void {
  let timer = 0;
  let current: Element | null = null;

  const release = () => {
    window.clearTimeout(timer);
    current = null;
    if (!held) return;
    held = false;
    // The banner's hue, kept on the page (hero.ts); none without a banner.
    const hue = Number(page.dataset['hue']);
    if (isShown(page)) setAmbientHue(Number.isFinite(hue) && page.dataset['hue'] ? hue : null);
  };

  const rest = (target: EventTarget | null) => {
    const card = target instanceof Element ? target.closest('.home-rails .card, .holiday-slot .card, .for-you-slot .card, .cw-slot .card') : null;
    if (card === current) return;
    current = card;
    window.clearTimeout(timer);
    // Between cards (a row's gap, a heading) it waits a little longer before going back to the banner's.
    if (!card) {
      timer = window.setTimeout(release, SETTLE_MS * 3);
      return;
    }
    const art = cardArt(card);
    if (!art) return;
    timer = window.setTimeout(() => {
      void artHue(art).then((hue) => {
        if (current !== card || hue === null || !isShown(page)) return;
        held = true;
        setAmbientHue(hue);
      });
    }, SETTLE_MS);
  };

  page.addEventListener('pointerover', (event) => rest(event.target));
  page.addEventListener('focusin', (event) => rest(event.target));
  page.addEventListener('pointerleave', release);
  page.addEventListener('focusout', (event) => {
    if (!(event.relatedTarget instanceof Element) || !page.contains(event.relatedTarget)) release();
  });
}
