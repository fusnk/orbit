import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'Kijken op deze telefoon',
  'remote.phone.play-on-pc': 'Afspelen op de pc',
  'remote.phone.episode-hint': 'Tik op een aflevering om die op deze telefoon te kijken.',
  'remote.phone.episode-line': 'S{season} · A{episode}',
  'remote.phone.sources': 'Bronnen',
  'remote.phone.sources-loading': 'Bronnen zoeken…',
  'remote.phone.sources-failed': 'Geen bronnen gevonden. Probeer het opnieuw.',
  'remote.phone.sources-none': 'Geen bronnen die deze pc naar een telefoon kan streamen. Torrents en downloads spelen alleen in Orbit.',
  'remote.phone.watch-starting': 'Starten…',
  'remote.phone.watch-buffering': 'Laden…',
  'remote.phone.watch-tap-play': 'Tik op afspelen om te beginnen.',
  'remote.phone.watch-failed': 'Deze bron speelde niet af. Probeer een andere.',
  'remote.phone.watch-gone': 'De bronnen zijn veranderd. Kies er opnieuw een.',
  'remote.phone.watch-no-ffmpeg': 'Om op een telefoon te kijken heeft deze pc ffmpeg nodig. Installeer het (winget install ffmpeg) en start Orbit opnieuw.',
  'remote.phone.watch-unreachable': 'Orbit kon deze bron niet openen. Probeer een andere.',
  'remote.phone.watch-unplayable': 'Deze bron heeft geen video die een telefoon kan afspelen. Probeer een andere.',
  'remote.phone.watch-slow': 'Deze bron start te traag. Probeer een andere.',
  'remote.phone.watch-hint': 'Sleep om overal heen te springen. Een deel dat nog niet klaar is, duurt een paar seconden.',
  'remote.phone.watch-resuming': 'Verder vanaf {position}',
  'remote.settings.tailnet': 'Buitenshuis: open met Tailscale op je telefoon {address} en koppel hem één keer met een code. Zet die pagina op je beginscherm om hem overal te gebruiken.',
};
