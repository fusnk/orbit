import { describe, expect, it } from 'vitest';
import { sourceGroups, type PlayableSource } from './panels';

const source = (id: string, label: string, addon: string, meta: string): PlayableSource => ({ id, url: `https://example.invalid/${id}`, addon, label, meta });

describe('sourceGroups', () => {
  it('puts copies that read the same in one row, under their resolution', () => {
    const groups = sourceGroups(
      [
        source('a', '2160p', 'AIO', 'HEVC · 58 GB · Remux'),
        source('b', '1080p', 'AIO', 'H.264 · 4.5 GB · Remux'),
        source('c', '1080p', 'AIO', 'H.264 · 4.5 GB · Remux'),
        source('d', '1080p', 'Torrentio', 'H.264 · 4.5 GB · Remux'),
        source('e', '1080p', 'AIO', 'H.264 · 4.5 GB · Remux'),
      ],
      'a',
    );
    expect(groups.map((g) => [g.label, g.count])).toEqual([['2160p', 1], ['1080p', 4]]);
    // Another addon's same release stays its own row; the best ranked copy leads its row.
    expect(groups[1]!.copies.map((c) => c.map((s) => s.id))).toEqual([['b', 'c', 'e'], ['d']]);
  });

  it('never piles an uncached copy with a ready one that reads the same', () => {
    const ready = source('a', '1080p', 'Torrentio', 'x');
    const waiting = { ...source('b', '1080p', 'Torrentio', 'x'), autoplay: 'uncached' as const };
    const groups = sourceGroups([waiting, ready], 'z');
    expect(groups[0]!.copies.map((c) => c.map((s) => s.id))).toEqual([['b'], ['a']]);
  });

  it('keeps the one playing on a row of its own, and needs no heading for one resolution', () => {
    const groups = sourceGroups([source('a', '1080p', 'AIO', 'x'), source('b', '1080p', 'AIO', 'x'), source('c', '1080p', 'AIO', 'x')], 'b');
    expect(groups).toHaveLength(1);
    expect(groups[0]!.label).toBeNull();
    expect(groups[0]!.copies.map((c) => c.map((s) => s.id))).toEqual([['a', 'c'], ['b']]);
  });

  it('keeps a source that failed lately on a row of its own, so its note shows', () => {
    const groups = sourceGroups([source('a', '1080p', 'AIO', 'x'), source('b', '1080p', 'AIO', 'x'), source('c', '1080p', 'AIO', 'x')], 'z', (s) => s.id === 'a');
    expect(groups[0]!.copies.map((c) => c.map((s) => s.id))).toEqual([['a'], ['b', 'c']]);
  });
});
