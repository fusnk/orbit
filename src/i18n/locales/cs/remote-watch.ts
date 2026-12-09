import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'Sledovat na tomto telefonu',
  'remote.phone.play-on-pc': 'Přehrát na PC',
  'remote.phone.episode-hint': 'Klepnutím na díl ho pustíte na tomto telefonu.',
  'remote.phone.episode-line': 'S{season} · D{episode}',
  'remote.phone.sources': 'Zdroje',
  'remote.phone.sources-loading': 'Hledání zdrojů…',
  'remote.phone.sources-failed': 'Nepodařilo se najít zdroje. Zkuste to znovu.',
  'remote.phone.sources-none': 'Žádné zdroje, které by tento počítač mohl streamovat do telefonu. Torrenty a stažené soubory hrají jen v Orbitu.',
  'remote.phone.watch-starting': 'Spouštění…',
  'remote.phone.watch-buffering': 'Načítání…',
  'remote.phone.watch-tap-play': 'Klepnutím na přehrát začnete.',
  'remote.phone.watch-failed': 'Tento zdroj se nepřehrál. Zkuste jiný.',
  'remote.phone.watch-gone': 'Zdroje se změnily. Vyberte znovu.',
  'remote.phone.watch-no-ffmpeg': 'Ke sledování na telefonu potřebuje tento počítač ffmpeg. Nainstalujte ho (winget install ffmpeg) a restartujte Orbit.',
  'remote.phone.watch-unreachable': 'Orbit nedokázal tento zdroj otevřít. Zkuste jiný.',
  'remote.phone.watch-unplayable': 'Tento zdroj nemá video, které telefon přehraje. Zkuste jiný.',
  'remote.phone.watch-slow': 'Tento zdroj se spouští příliš pomalu. Zkuste jiný.',
  'remote.phone.watch-hint': 'Tažením skočíte kamkoli. Část, která ještě není připravená, se spouští pár sekund.',
  'remote.phone.watch-resuming': 'Pokračování od {position}',
  'remote.settings.tailnet': 'Mimo domov: s Tailscale v telefonu otevřete {address} a jednou ho spárujte kódem. Přidejte si stránku na plochu a používejte ji kdekoli.',
};
