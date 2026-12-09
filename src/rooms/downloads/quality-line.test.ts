import { describe, expect, it } from 'vitest';
import { qualityLine } from './quality-line';

describe('qualityLine', () => {
  it('leaves out the addon’s size once the file’s own is known', () => {
    expect(qualityLine('1080p · x265 · 4.2 GB', true)).toBe('1080p · x265');
    expect(qualityLine('4K · HDR10 · 17.1 GiB · Torrentio', true)).toBe('4K · HDR10 · Torrentio');
  });

  it('keeps it while the file’s size is unknown', () => {
    expect(qualityLine('1080p · x265 · 4.2 GB', false)).toBe('1080p · x265 · 4.2 GB');
  });

  it('keeps parts that only look like numbers', () => {
    expect(qualityLine('720p · 5.1 · 2 audio tracks', true)).toBe('720p · 5.1 · 2 audio tracks');
  });

  it('has nothing to say without a label', () => {
    expect(qualityLine(null, true)).toBe('');
  });
});
