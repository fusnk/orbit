import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('./ipc', () => ({ settings: { get: async () => null, set: async () => {} } }));

const { audioKey, badgeKeyOf, codecKey, hdrKey, parseBadgePack, pictureKey, QUALITY_KEYS } = await import('./badge-pack');

describe('reading a badge pack', () => {
  it('reads a list of badges with ids and addresses (a badge pack’s orbit-badges.json), ignoring its patterns', () => {
    const pack = parseBadgePack({
      name: 'Orbit Media Logos',
      assetMode: 'remote',
      badges: [
        { id: '4k-ultra-hd', match: '(?i)\\b(4k|2160p)\\b', src: 'https://raw.example/Badges/4k.png', localSrc: '/badges/4k.png' },
        { id: 'dolby-vision', src: 'https://raw.example/Badges/dv.png' },
        { id: 'dolby-atmos', src: 'https://raw.example/Badges/atmos.png' },
        { id: 'something-new', src: 'https://raw.example/Badges/new.png' },
      ],
    });
    expect(pack?.name).toBe('Orbit Media Logos');
    expect([...pack!.sources]).toEqual([
      ['4k-ultra-hd', 'https://raw.example/Badges/4k.png'],
      ['dolby-vision', 'https://raw.example/Badges/dv.png'],
      ['dolby-atmos', 'https://raw.example/Badges/atmos.png'],
    ]);
  });

  it('reads a map of names to addresses, with other names for the same badge, relative to where it came from', () => {
    const pack = parseBadgePack({ badges: { '4K': '4k.png', ATMOS: 'sound/atmos.png', 'DTS:X': 'https://cdn.example/dtsx.png' } }, 'https://packs.example/mine/pack.json');
    expect(Object.fromEntries(pack!.sources)).toEqual({ '4k-ultra-hd': 'https://packs.example/mine/4k.png', 'dolby-atmos': 'https://packs.example/mine/sound/atmos.png', 'dts-x': 'https://cdn.example/dtsx.png' });
  });

  it('takes only https pictures: no other schemes, no addresses with a sign-in in them', () => {
    const pack = parseBadgePack({ badges: { '4k': 'http://plain.example/4k.png', atmos: 'file:///C:/x.png', hdr10: 'https://user:pass@x.example/h.png', dv: 'javascript:alert(1)', remux: 'https://ok.example/remux.png' } });
    expect([...pack!.sources.keys()]).toEqual(['remux']);
  });

  it('isn’t a pack without any picture it can use, or when it isn’t an object', () => {
    expect(parseBadgePack({ badges: { '4k': 'relative.png' } })).toBeNull();
    expect(parseBadgePack({ badges: [] })).toBeNull();
    expect(parseBadgePack(['not', 'a', 'pack'])).toBeNull();
    expect(parseBadgePack(null)).toBeNull();
  });

  it('knows a badge by other names packs use', () => {
    expect(badgeKeyOf('2160p')).toBe('4k-ultra-hd');
    expect(badgeKeyOf('HDR10+')).toBe('hdr10-plus');
    expect(badgeKeyOf('x265')).toBe('hevc');
    expect(badgeKeyOf('Blu-ray')).toBe('blu-ray-disc');
    expect(badgeKeyOf('Dolby Vision')).toBe('dolby-vision');
    expect(badgeKeyOf('DTS HD MA')).toBe('dts-hd-master-audio');
    expect(badgeKeyOf('coffee')).toBeNull();
  });
});

describe('which badges a source has', () => {
  it('its HDR, sound and codec', () => {
    expect([hdrKey('Dolby Vision'), hdrKey('HDR10+'), hdrKey(undefined)]).toEqual(['dolby-vision', 'hdr10-plus', null]);
    expect([audioKey('Atmos'), audioKey('5.1'), audioKey('Stereo')]).toEqual(['dolby-atmos', '51-audio', null]);
    expect([codecKey('HEVC'), codecKey('H.264'), codecKey('VP9')]).toEqual(['hevc', 'avc', null]);
  });

  it('the title page’s and the player’s badges map to the same keys', () => {
    expect(QUALITY_KEYS['DTS:X']).toBe('dts-x');
    expect(pictureKey('1080p')).toBe('1080p-full-hd');
    expect(pictureKey('SD')).toBe('480p-sd');
    expect(pictureKey('CC')).toBeNull();
  });
});
