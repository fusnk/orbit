/**
 * The app's tooltips: one bubble, drawn in the Look's colours, for anything with a `title` outside the player
 * (whose controls have their own, rooms/player/tooltips.ts). Windows drew these itself, late (about a second),
 * in its own style, the same over every Look; this one comes after a short pause, at once when moving from one
 * control to the next, and goes on a press, a key, a scroll or when the pointer leaves.
 *
 * While its control is pointed at, the `title` waits in `data-tip-title` so Windows' own doesn't show as well,
 * and goes back when the pointer leaves (screen readers and keyboard focus never see it moved). A shortcut's key
 * (`showShortcut`, lib/keymap.ts) shows as keycaps.
 */
import { h } from '../lib/dom';
import { keyCaps } from '../lib/keymap';

/** The pause before the first one shows. */
export const TIP_DELAY_MS = 500;
/** Within this long of one hiding, the next shows at once (moving along a toolbar). */
export const TIP_WARM_MS = 400;
const MARGIN = 8;
const GAP = 8;

/** The control a `title` belongs to for this target, or null where the app's tooltip doesn't apply. */
export function tipOwner(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const owner = target.closest<HTMLElement>('[title], [data-tip-title]');
  if (!owner || !(owner instanceof HTMLElement)) return null;
  // The player draws its own; fields show what's typed; a frame or the page itself isn't a control.
  if (owner.closest('.player, [data-tooltip-label], [data-tooltip-action]')) return null;
  if (owner.matches('input, textarea, select, [contenteditable], iframe, html, body')) return null;
  return owner;
}

/**
 * Where the bubble goes: under a control near the top of the window (the bar's), above anything else; kept on screen.
 * `beside` (a menu standing down the side of the window, its items one under another): level with the control, past
 * its inline end, so it never covers the item above or below (showcase 12-08: Search's covered Downloads' name).
 */
export function tipPlace(
  anchor: { left: number; top: number; width: number; height: number },
  tip: { width: number; height: number },
  view: { width: number; height: number },
  beside?: 'ltr' | 'rtl',
): { left: number; top: number } {
  if (beside) {
    const left = beside === 'rtl' ? anchor.left - tip.width - GAP : anchor.left + anchor.width + GAP;
    const top = anchor.top + (anchor.height - tip.height) / 2;
    return {
      left: Math.round(Math.max(MARGIN, Math.min(left, view.width - tip.width - MARGIN))),
      top: Math.round(Math.max(MARGIN, Math.min(top, view.height - tip.height - MARGIN))),
    };
  }
  const below = anchor.top + anchor.height + GAP;
  const above = anchor.top - tip.height - GAP;
  const top = above < MARGIN || anchor.top < view.height * 0.12 ? below : above;
  const left = anchor.left + (anchor.width - tip.width) / 2;
  return {
    left: Math.round(Math.max(MARGIN, Math.min(left, view.width - tip.width - MARGIN))),
    top: Math.round(Math.max(MARGIN, Math.min(top, view.height - tip.height - MARGIN))),
  };
}

export function installTooltips(): () => void {
  const tip = h('div', { class: 'app-tip', role: 'tooltip', 'aria-hidden': 'true', hidden: true });
  document.body.append(tip);
  let owner: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watch: ReturnType<typeof setInterval> | undefined;
  let lastHidden = -Infinity;

  /** The title moved out of the way while pointed at; code that sets it meanwhile is caught by `titles`. */
  const stash = (el: HTMLElement) => {
    const title = el.getAttribute('title');
    if (title === null) return;
    el.dataset.tipTitle = title;
    el.removeAttribute('title');
  };
  const restore = (el: HTMLElement) => {
    const title = el.dataset.tipTitle;
    delete el.dataset.tipTitle;
    if (title !== undefined && !el.hasAttribute('title')) el.setAttribute('title', title);
  };
  // A control that changes its title while pointed at (My Library → In My Library): the new one is used, and kept out of Windows' way.
  const titles = new MutationObserver(() => {
    if (!owner) return;
    if (owner.hasAttribute('title')) {
      stash(owner);
      if (!tip.hidden) fill();
    }
  });

  const fill = () => {
    if (!owner) return;
    const text = owner.dataset.tipTitle ?? '';
    const key = owner.dataset.tipKey;
    const label = owner.dataset.tipLabel;
    // A shortcut's own label and key (showShortcut): the key as keycaps rather than "(Ctrl+K)".
    if (key && label && text.includes(label)) tip.replaceChildren(h('span', {}, label), h('span', { class: 'app-tip-keys', dir: 'ltr' }, ...keyCaps(key).map((part) => h('kbd', {}, part))));
    else tip.replaceChildren(text);
  };

  const show = () => {
    timer = undefined;
    if (!owner || !owner.isConnected || !owner.dataset.tipTitle) return;
    // A card with hover details on (hover-info.ts) shows its name in those; a bubble as well overlapped them.
    if (owner.dataset.hoverInfo === 'on') return;
    fill();
    tip.dir = document.documentElement.dir || 'ltr';
    tip.lang = document.documentElement.lang;
    tip.hidden = false;
    // A menu down the side of the window (sidebar, rail): its items stack, so the bubble goes beside, not over the next one.
    const menu = owner.closest('.nav')?.getBoundingClientRect();
    const beside = menu && menu.height > menu.width ? (tip.dir === 'rtl' ? 'rtl' : 'ltr') : undefined;
    const place = tipPlace(owner.getBoundingClientRect(), tip.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }, beside);
    tip.style.left = `${place.left}px`;
    tip.style.top = `${place.top}px`;
    // Gone with its control (the page changed under the pointer, a menu closed).
    clearInterval(watch);
    watch = setInterval(() => {
      if (!owner?.isConnected || !owner.checkVisibility()) hide();
    }, 250);
  };

  /** Hides the bubble; the title stays moved until the pointer leaves (or Windows' would show at once). */
  const hide = () => {
    clearTimeout(timer);
    timer = undefined;
    clearInterval(watch);
    if (!tip.hidden) lastHidden = performance.now();
    tip.hidden = true;
  };

  const leave = () => {
    hide();
    titles.disconnect();
    if (owner) restore(owner);
    owner = null;
  };

  const onOver = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    const next = tipOwner(event.target);
    if (next === owner) return;
    const warm = !tip.hidden || performance.now() - lastHidden < TIP_WARM_MS;
    leave();
    if (!next) return;
    owner = next;
    stash(next);
    if (!next.dataset.tipTitle) return;
    titles.observe(next, { attributes: true, attributeFilter: ['title'] });
    timer = setTimeout(show, warm ? 0 : TIP_DELAY_MS);
  };
  const onOut = (event: PointerEvent) => {
    if (owner && !(event.relatedTarget instanceof Node && owner.contains(event.relatedTarget))) leave();
  };

  document.addEventListener('pointerover', onOver, true);
  document.addEventListener('pointerout', onOut, true);
  // Anything done hides it: a press, a key, a scroll, the window losing focus.
  const quiet = () => {
    hide();
    // Pressed, it stays quiet until the pointer moves on (no reappearing over a menu it opened).
    lastHidden = -Infinity;
  };
  for (const type of ['pointerdown', 'keydown', 'wheel'] as const) document.addEventListener(type, quiet, true);
  document.addEventListener('scroll', quiet, true);
  window.addEventListener('blur', leave);

  return () => {
    leave();
    document.removeEventListener('pointerover', onOver, true);
    document.removeEventListener('pointerout', onOut, true);
    for (const type of ['pointerdown', 'keydown', 'wheel'] as const) document.removeEventListener(type, quiet, true);
    document.removeEventListener('scroll', quiet, true);
    window.removeEventListener('blur', leave);
    tip.remove();
  };
}
