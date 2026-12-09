/**
 * What an older Mac's WebView lacks, filled in before anything uses it.
 *
 * On a Mac the page runs in the system's WebKit, as new as the Mac's Safari. `checkVisibility()`
 * arrived in Safari 17.4, so on a Mac with an older Safari every call threw: the player's layout,
 * its key trap, tooltips, the palette and Glass all broke. Windows' WebView2 has always had it,
 * so there this installs nothing.
 */

interface VisibilityOptions {
  checkOpacity?: boolean;
  opacityProperty?: boolean;
  checkVisibilityCSS?: boolean;
  visibilityProperty?: boolean;
  contentVisibilityAuto?: boolean;
}

/** `Element.checkVisibility` as the spec defines it, for an engine without `content-visibility`. */
export function checkVisibility(this: Element, options: VisibilityOptions = {}): boolean {
  // No box: not in the page, or `display: none` on it or above it.
  if (!this.isConnected || this.getClientRects().length === 0) return false;
  if (options.checkVisibilityCSS || options.visibilityProperty) {
    if (getComputedStyle(this).visibility !== 'visible') return false;
  }
  if (options.checkOpacity || options.opacityProperty) {
    if (getComputedStyle(this).opacity === '0') return false;
    for (let el = this.parentElement; el; el = el.parentElement) {
      if (getComputedStyle(el).opacity === '0') return false;
    }
  }
  return true;
}

export function installOlderWebKit(proto: Element): void {
  if (typeof proto.checkVisibility !== 'function') {
    Object.defineProperty(proto, 'checkVisibility', { value: checkVisibility, configurable: true, writable: true });
  }
}

if (typeof Element !== 'undefined') installOlderWebKit(Element.prototype);
