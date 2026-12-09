import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'Regarder sur ce téléphone',
  'remote.phone.play-on-pc': 'Lire sur le PC',
  'remote.phone.episode-hint': 'Touchez un épisode pour le regarder sur ce téléphone.',
  'remote.phone.episode-line': 'S{season} · É{episode}',
  'remote.phone.sources': 'Sources',
  'remote.phone.sources-loading': 'Recherche de sources…',
  'remote.phone.sources-failed': 'Impossible de trouver des sources. Réessayez.',
  'remote.phone.sources-none': 'Aucune source que ce PC peut diffuser sur un téléphone. Les torrents et les téléchargements se lisent seulement dans Orbit.',
  'remote.phone.watch-starting': 'Démarrage…',
  'remote.phone.watch-buffering': 'Chargement…',
  'remote.phone.watch-tap-play': 'Touchez lecture pour démarrer.',
  'remote.phone.watch-failed': 'Cette source n’a pas pu être lue. Essayez-en une autre.',
  'remote.phone.watch-gone': 'Les sources ont changé. Choisissez-en une à nouveau.',
  'remote.phone.watch-no-ffmpeg': 'Pour regarder sur un téléphone, ce PC a besoin de ffmpeg. Installez-le (winget install ffmpeg), puis redémarrez Orbit.',
  'remote.phone.watch-unreachable': 'Orbit n’a pas pu ouvrir cette source. Essayez-en une autre.',
  'remote.phone.watch-unplayable': 'Cette source n’a pas de vidéo lisible par un téléphone. Essayez-en une autre.',
  'remote.phone.watch-slow': 'Cette source est trop lente à démarrer. Essayez-en une autre.',
  'remote.phone.watch-hint': 'Faites glisser pour aller n’importe où. Une partie pas encore prête met quelques secondes à démarrer.',
  'remote.phone.watch-resuming': 'Reprise à {position}',
  'remote.settings.tailnet': 'Hors de chez vous : avec Tailscale sur votre téléphone, ouvrez {address} et associez-le une fois avec un code. Ajoutez cette page à l’écran d’accueil pour l’utiliser partout.',
};
