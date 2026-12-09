/** A part of a download's label that is the source's size as its addon gave it ("4.2 GB", "700 MB"). */
const SIZE = /^\d[\d.,]*\s?[KMGT]i?B$/i;

/**
 * A download's label (its source's quality, codec and size, as picked) for its row. Once the file's own size is
 * known the row shows that, so the addon's guess is left out: a row read "1080p · x265 · 4.2 GB · 3.9 GB".
 */
export function qualityLine(label: string | null | undefined, sized: boolean): string {
  if (!label) return '';
  if (!sized) return label;
  return label
    .split(' · ')
    .filter((part) => !SIZE.test(part.trim()))
    .join(' · ');
}
