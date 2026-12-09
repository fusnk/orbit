/**
 * A text field that had focus (Search's, the command palette's) leaves the browser's selection behind once
 * it loses focus or leaves the page, and nothing in the page can see it (it reads as none). From then on,
 * every frame drawn anywhere (a paused player's, a banner's drift) had the browser search the whole page for
 * a place to put it: on a big Home, most of a core, for the rest of the session. Letting go of it once the
 * field is left ends that.
 */

const isTextField = (el: Element | null): boolean => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);

/**
 * Drops the selection the page can't see (it reads as none), unless a text field has focus now (it's that
 * field's caret). Text the person is selecting or has selected (a range, or the caret a press starts it with) stays.
 */
export function clearStaleSelection(): void {
  const selection = document.getSelection();
  if (selection?.type === 'None' && !isTextField(document.activeElement)) selection.removeAllRanges();
}

/** Clears it each time a text field is left. Call once at startup; a view taken off the page calls `clearStaleSelection` itself (router.ts). */
export function clearSelectionsLeftByFields(): void {
  document.addEventListener('focusout', (event) => {
    // After focus has moved: to another field, it keeps its caret.
    if (event.target instanceof Element && isTextField(event.target)) setTimeout(clearStaleSelection, 0);
  }, true);
}
