/**
 * Modal layers over the app: menus, drawers, the profile switcher. They can
 * stack (a ⋯ menu inside a drawer), and only the topmost is interactive: the
 * app and every layer beneath it are `inert`, so focus, Tab and spatial
 * navigation can't escape into them. The app becomes interactive again only
 * when the last layer closes.
 *
 * A popover (a ⋯ menu, the genre picker) leaves the app as it is instead: making
 * it `inert` made the browser restyle every element of every page, there and back,
 * so opening one on a long Discover grid took a tenth of a second or more. A
 * see-through cover under it catches the mouse (`.layer-cover`), the arrows leave
 * to the popover while it's open (`coveringPopover`, spatial.ts), Tab wraps inside it
 * (`wrapTab`) and screen readers are told the app is hidden.
 */

interface Inertable {
  inert: boolean;
}

interface Layer {
  element: Inertable;
  close: (() => void) | null;
  popover: boolean;
}

export function createLayers(app: () => Inertable | null) {
  const stack: Layer[] = [];

  function sync(): void {
    const shell = app();
    if (shell) shell.inert = stack.some((layer) => !layer.popover);
    stack.forEach((layer, i) => (layer.element.inert = i < stack.length - 1));
  }

  /**
   * Adds `element` on top; `close` dismisses it (see `closeAll`), or null for a layer only its own
   * controls end (first-run setup: whatever was typed in it must survive the page changing behind it).
   * A `popover` leaves the app interactive (see above). Returns the removal, for when it closes.
   */
  function push(element: Inertable, close: (() => void) | null, popover = false): () => void {
    const layer = { element, close, popover };
    stack.push(layer);
    sync();
    return () => {
      const index = stack.indexOf(layer);
      if (index < 0) return;
      stack.splice(index, 1);
      element.inert = false;
      sync();
    };
  }

  /** Closes every layer that can be dismissed, topmost first (e.g. when the page changes under them). */
  function closeAll(): void {
    for (const layer of [...stack].reverse()) layer.close?.();
  }

  /** The topmost layer, the only one that's interactive. */
  const top = (): Inertable | undefined => stack.at(-1)?.element;

  /** Open layers are all popovers: the app isn't `inert`, but it's behind one, out of reach. */
  const covered = (): boolean => stack.length > 0 && stack.every((layer) => layer.popover);

  return { push, closeAll, top, covered };
}

const layers = createLayers(() => document.getElementById('app'));

let tabListening = false;
/** `createLayers().push` for the app's own layers, each of which keeps Tab inside it (`wrapTab`). */
export function pushLayer(element: HTMLElement, close: (() => void) | null, options: { popover?: boolean } = {}): () => void {
  if (!tabListening) {
    tabListening = true;
    // One listener for every layer, so a new menu or drawer can't forget it. On the document, after
    // the layer's own handlers: one that uses Tab itself (the palette's groups) has already taken it.
    document.addEventListener('keydown', (event) => {
      const top = layers.top();
      if (top && !event.defaultPrevented) wrapTab(top as HTMLElement, event);
    });
  }
  const remove = layers.push(element, close, !!options.popover);
  if (!options.popover) return remove;
  const lift = coverApp(element);
  return () => {
    remove();
    lift();
  };
}
export const closeLayers = layers.closeAll;

/**
 * The popover on top when the open layers are all popovers: the app (and anything else behind, like Theme Studio's
 * panel, which follows the app's `inert`) isn't `inert` then, so the arrows keep to it (spatial.ts).
 */
export const coveringPopover = (): HTMLElement | null => (layers.covered() ? (layers.top() as HTMLElement) : null);

let covers = 0;
/**
 * Under a popover: a see-through cover over the window, which takes the clicks, hovering and wheel the `inert` app
 * would have let pass (a click outside still closes it, the menus' own handlers seeing it), and the app hidden from
 * screen readers. Returns the lift.
 */
function coverApp(popover: HTMLElement): () => void {
  const cover = document.createElement('div');
  cover.className = 'layer-cover';
  cover.setAttribute('aria-hidden', 'true');
  // Under the popover, in its stacking order: right before it, or atop the page if it isn't in place yet.
  if (popover.parentElement === document.body) popover.before(cover);
  else document.body.append(cover);
  // On the window, so it's heard before the popover's own outside-press handler (on the document) closes it.
  let pressed = false;
  const press = (event: PointerEvent) => (pressed ||= event.target === cover);
  window.addEventListener('pointerdown', press, true);
  const app = document.getElementById('app');
  if (covers++ === 0) app?.setAttribute('aria-hidden', 'true');
  let lifted = false;
  return () => {
    if (lifted) return;
    lifted = true;
    window.removeEventListener('pointerdown', press, true);
    if (--covers === 0) app?.removeAttribute('aria-hidden');
    // Closed by a press on the cover (outside the popover): it stays until that press ends, so its release and
    // click don't land on whatever is under it (a card would open), as with the `inert` app the press began on.
    if (!pressed) return cover.remove();
    const done = () => {
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      clearTimeout(cap);
      cover.remove();
    };
    const end = () => setTimeout(done);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    const cap = setTimeout(done, 2000);
  };
}

/**
 * Keeps Tab inside an open layer. The app behind is inert (or covered, under a popover), so Tab past either end
 * would leave for the page itself (focus on <body>, outside the layer): it wraps around instead.
 */
export function wrapTab(layer: HTMLElement, event: KeyboardEvent): void {
  if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return;
  // Only what Tab itself stops at: the window's buttons in a layer (the profile picker's, a drawer's) are
  // tabindex="-1", mouse only. Counted as the first, Shift+Tab from the real first fell out of the layer onto the
  // page, and Tab from the last landed on Minimize.
  const controls = [...layer.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]')].filter((el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0);
  const first = controls[0];
  const last = controls.at(-1);
  // Nothing to Tab to (an empty alerts panel): focus stays in the layer instead of falling onto the page.
  if (!first || !last) {
    event.preventDefault();
    if (!layer.contains(document.activeElement)) layer.focus({ preventScroll: true });
    return;
  }
  const edge = event.shiftKey ? first : last;
  const active = document.activeElement;
  // Also when focus is on the layer itself, or already left it (the page, <body>).
  if (active !== edge && active !== layer && layer.contains(active)) return;
  event.preventDefault();
  // Scrolled into view: the layer may scroll on a short window, and the other end is out of sight.
  (event.shiftKey ? last : first).focus();
}
