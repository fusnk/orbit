import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'Ver en este móvil',
  'remote.phone.play-on-pc': 'Reproducir en el PC',
  'remote.phone.episode-hint': 'Toca un episodio para verlo en este móvil.',
  'remote.phone.episode-line': 'T{season} · E{episode}',
  'remote.phone.sources': 'Fuentes',
  'remote.phone.sources-loading': 'Buscando fuentes…',
  'remote.phone.sources-failed': 'No se encontraron fuentes. Inténtalo de nuevo.',
  'remote.phone.sources-none': 'No hay fuentes que este PC pueda enviar a un móvil. Los torrents y las descargas solo se reproducen en Orbit.',
  'remote.phone.watch-starting': 'Iniciando…',
  'remote.phone.watch-buffering': 'Cargando…',
  'remote.phone.watch-tap-play': 'Toca reproducir para empezar.',
  'remote.phone.watch-failed': 'Esta fuente no se reprodujo. Prueba con otra.',
  'remote.phone.watch-gone': 'Las fuentes cambiaron. Elige una de nuevo.',
  'remote.phone.watch-no-ffmpeg': 'Para ver en un móvil, este PC necesita ffmpeg. Instálalo (winget install ffmpeg) y reinicia Orbit.',
  'remote.phone.watch-unreachable': 'Orbit no pudo abrir esta fuente. Prueba con otra.',
  'remote.phone.watch-unplayable': 'Esta fuente no tiene vídeo que un móvil pueda reproducir. Prueba con otra.',
  'remote.phone.watch-slow': 'Esta fuente tarda demasiado en empezar. Prueba con otra.',
  'remote.phone.watch-hint': 'Arrastra para saltar a cualquier punto. Una parte que aún no está lista tarda unos segundos en empezar.',
  'remote.phone.watch-resuming': 'Reanudando en {position}',
  'remote.settings.tailnet': 'Fuera de casa: con Tailscale en el móvil, abre {address} y vincúlalo una vez con un código. Añade esa página a la pantalla de inicio para usarla en cualquier sitio.',
};
