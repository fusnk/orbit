import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'Auf diesem Handy ansehen',
  'remote.phone.play-on-pc': 'Am PC abspielen',
  'remote.phone.episode-hint': 'Tippe auf eine Folge, um sie auf diesem Handy anzusehen.',
  'remote.phone.episode-line': 'S{season} · F{episode}',
  'remote.phone.sources': 'Quellen',
  'remote.phone.sources-loading': 'Quellen werden gesucht…',
  'remote.phone.sources-failed': 'Keine Quellen gefunden. Versuch es noch einmal.',
  'remote.phone.sources-none': 'Keine Quellen, die dieser PC aufs Handy streamen kann. Torrents und Downloads laufen nur in Orbit.',
  'remote.phone.watch-starting': 'Wird gestartet…',
  'remote.phone.watch-buffering': 'Wird geladen…',
  'remote.phone.watch-tap-play': 'Tippe auf Wiedergabe, um zu starten.',
  'remote.phone.watch-failed': 'Diese Quelle ließ sich nicht abspielen. Versuch eine andere.',
  'remote.phone.watch-gone': 'Die Quellen haben sich geändert. Wähle erneut eine aus.',
  'remote.phone.watch-no-ffmpeg': 'Zum Ansehen auf dem Handy braucht dieser PC ffmpeg. Installiere es (winget install ffmpeg) und starte Orbit neu.',
  'remote.phone.watch-unreachable': 'Orbit konnte diese Quelle nicht öffnen. Versuch eine andere.',
  'remote.phone.watch-unplayable': 'Diese Quelle hat kein Video, das ein Handy abspielen kann. Versuch eine andere.',
  'remote.phone.watch-slow': 'Diese Quelle startet zu langsam. Versuch eine andere.',
  'remote.phone.watch-hint': 'Ziehen, um an jede Stelle zu springen. Ein Teil, der noch nicht bereit ist, braucht ein paar Sekunden.',
  'remote.phone.watch-resuming': 'Weiter ab {position}',
  'remote.settings.tailnet': 'Unterwegs: Öffne mit Tailscale auf dem Handy {address} und kopple es einmal mit einem Code. Leg die Seite auf den Home-Bildschirm, um sie überall zu nutzen.',
};
