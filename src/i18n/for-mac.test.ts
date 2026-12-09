import { describe, expect, it } from 'vitest';
import { forMac } from '.';

describe('strings on a Mac', () => {
  it('say Mac where the Windows wording says PC', () => {
    const mac = forMac({
      a: 'Download to this PC',
      b: 'Smooth on weak PCs',
      c: 'Ce qu’Orbit garde sur ce PC',
      d: 'オフライン視聴のために、OrbitがこのPCに保存するもの。',
      e: 'Плавно на слабых ПК',
      f: 'Uses PCM audio and a PCIe card', // only the word PC
      g: 'Orbit keeps it on this computer',
      h: 'heeft deze pc ffmpeg nodig. Installeer het (winget install ffmpeg)',
    });
    expect(mac).toEqual({
      a: 'Download to this Mac',
      b: 'Smooth on weak Macs',
      c: 'Ce qu’Orbit garde sur ce Mac',
      d: 'オフライン視聴のために、OrbitがこのMacに保存するもの。',
      e: 'Плавно на слабых Mac',
      f: 'Uses PCM audio and a PCIe card',
      g: 'Orbit keeps it on this computer',
      h: 'heeft deze Mac ffmpeg nodig. Installeer het (brew install ffmpeg)',
    });
  });
});
