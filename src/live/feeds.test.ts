import { describe, expect, it } from 'vitest';
import { feedName, MAX_FEEDS, otherFeeds } from './feeds';
import type { TvChannel } from './iptv';

const ch = (name: string, key = name, source = 'a'): TvChannel => ({ source, key, name, logo: null, group: null, favourite: false, rank: null, listed: false, archive: 0 });

describe('feedName', () => {
  it('leaves out picture quality and backup tags', () => {
    expect(feedName('UK: BBC One HD')).toBe('uk bbc one');
    expect(feedName('UK | BBC ONE FHD')).toBe('uk bbc one');
    expect(feedName('UK: BBC One (Backup)')).toBe('uk bbc one');
    expect(feedName('|UK| BBC One 4K HEVC')).toBe('uk bbc one');
    expect(feedName('🇬🇧 BBC One 1080p')).toBe('bbc one');
  });

  it('keeps what tells channels apart', () => {
    expect(feedName('UK: ITV1 +1')).not.toBe(feedName('UK: ITV1'));
    expect(feedName('US: Fox')).not.toBe(feedName('UK: Fox'));
    expect(feedName('BBC One Scotland')).not.toBe(feedName('BBC One'));
    expect(feedName('Sky Sports Main Event')).toBe('sky sports main event');
  });

  it('is empty for a name of tags only', () => {
    expect(feedName('HD')).toBe('');
    expect(feedName('---')).toBe('');
  });

  it('folds accents', () => {
    expect(feedName('Télé Québec HD')).toBe(feedName('TELE QUEBEC'));
  });
});

describe('otherFeeds', () => {
  const playing = ch('UK: BBC One HD', '1');
  const all = [playing, ch('UK: BBC One FHD', '2'), ch('UK: BBC Two HD', '3'), ch('UK | BBC ONE', '9', 'b'), ch('UK: BBC One SD', '4'), ch('UK: BBC One +1', '5')];

  it('finds the same channel under other names, its own source first', () => {
    expect(otherFeeds(playing, all).map((c) => `${c.source}/${c.key}`)).toEqual(['a/2', 'a/4', 'b/9']);
  });

  it('never offers the channel itself', () => {
    expect(otherFeeds(playing, [playing])).toEqual([]);
  });

  it('offers at most a few', () => {
    const many = Array.from({ length: 10 }, (_, i) => ch('BBC One HD', `k${i}`));
    expect(otherFeeds(ch('BBC One'), many)).toHaveLength(MAX_FEEDS);
  });

  it('offers nothing for a name of tags only', () => {
    expect(otherFeeds(ch('HD'), [ch('HD', 'x'), ch('SD', 'y')])).toEqual([]);
  });
});
