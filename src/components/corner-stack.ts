import { h } from '../lib/dom';

/**
 * The artwork's top corner (the end side) where a card's marks stack: the watched check, a logo card's score and
 * a Top 10 badge (styles.css `.corner-stack`). Each takes its own room, a gap apart, so none is drawn over
 * another whatever their sizes. Made when the first mark comes.
 */
export function cornerStack(frame: Element): HTMLElement {
  let stack = frame.querySelector<HTMLElement>(':scope > .corner-stack');
  if (!stack) {
    stack = h('span', { class: 'corner-stack' });
    frame.append(stack);
  }
  return stack;
}
