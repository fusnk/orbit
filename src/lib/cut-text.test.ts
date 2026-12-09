import { describe, expect, it } from 'vitest';
import { cutText } from './cut-text';

describe('cutText', () => {
  it('cuts at the limit, in UTF-16 units', () => {
    expect(cutText('abcdef', 3)).toBe('abc');
    expect(cutText('abc', 3)).toBe('abc');
    expect(cutText('ab', 3)).toBe('ab');
    expect(cutText('abc', 0)).toBe('');
    expect(cutText('a🎬b', 3)).toBe('a🎬');
  });

  it('never keeps half an emoji', () => {
    expect(cutText('ab🎬c', 3)).toBe('ab');
    expect(cutText('🎬🎬', 3)).toBe('🎬');
    expect(cutText('🎬', 1)).toBe('');
  });
});
