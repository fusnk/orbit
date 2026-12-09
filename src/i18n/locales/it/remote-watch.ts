import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'Guarda su questo telefono',
  'remote.phone.play-on-pc': 'Riproduci sul PC',
  'remote.phone.episode-hint': 'Tocca un episodio per guardarlo su questo telefono.',
  'remote.phone.episode-line': 'S{season} · E{episode}',
  'remote.phone.sources': 'Fonti',
  'remote.phone.sources-loading': 'Ricerca delle fonti…',
  'remote.phone.sources-failed': 'Impossibile trovare fonti. Riprova.',
  'remote.phone.sources-none': 'Nessuna fonte che questo PC possa trasmettere a un telefono. Torrent e download si riproducono solo in Orbit.',
  'remote.phone.watch-starting': 'Avvio…',
  'remote.phone.watch-buffering': 'Caricamento…',
  'remote.phone.watch-tap-play': 'Tocca play per iniziare.',
  'remote.phone.watch-failed': 'Questa fonte non si è avviata. Provane un’altra.',
  'remote.phone.watch-gone': 'Le fonti sono cambiate. Scegline di nuovo una.',
  'remote.phone.watch-no-ffmpeg': 'Per guardare su un telefono, questo PC ha bisogno di ffmpeg. Installalo (winget install ffmpeg), poi riavvia Orbit.',
  'remote.phone.watch-unreachable': 'Orbit non è riuscito ad aprire questa fonte. Provane un’altra.',
  'remote.phone.watch-unplayable': 'Questa fonte non ha un video che un telefono possa riprodurre. Provane un’altra.',
  'remote.phone.watch-slow': 'Questa fonte è troppo lenta ad avviarsi. Provane un’altra.',
  'remote.phone.watch-hint': 'Trascina per saltare dove vuoi. Una parte non ancora pronta richiede qualche secondo.',
  'remote.phone.watch-resuming': 'Ripresa da {position}',
  'remote.settings.tailnet': 'Fuori casa: con Tailscale sul telefono, apri {address} e associalo una volta con un codice. Aggiungi la pagina alla schermata Home per usarla ovunque.',
};
