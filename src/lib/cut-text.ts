/**
 * `text` cut to at most `max` UTF-16 units, never between the two halves of an emoji (or any other
 * character past U+FFFF). Half of one is a lone surrogate: Tauri sends it as a `\ud83c` escape, and
 * Rust's JSON refuses the whole command for it (a title then can't be saved, a log line is lost).
 * Units, not characters, so a cap checked later with `maxLength` still holds.
 */
export function cutText(text: string, max: number): string {
  const cut = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}
