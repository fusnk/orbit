import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'Assistir neste celular',
  'remote.phone.play-on-pc': 'Reproduzir no PC',
  'remote.phone.episode-hint': 'Toque em um episódio para assisti-lo neste celular.',
  'remote.phone.episode-line': 'T{season} · E{episode}',
  'remote.phone.sources': 'Fontes',
  'remote.phone.sources-loading': 'Procurando fontes…',
  'remote.phone.sources-failed': 'Não foi possível encontrar fontes. Tente de novo.',
  'remote.phone.sources-none': 'Nenhuma fonte que este PC possa transmitir para um celular. Torrents e downloads só tocam no Orbit.',
  'remote.phone.watch-starting': 'Iniciando…',
  'remote.phone.watch-buffering': 'Carregando…',
  'remote.phone.watch-tap-play': 'Toque em reproduzir para começar.',
  'remote.phone.watch-failed': 'Esta fonte não reproduziu. Tente outra.',
  'remote.phone.watch-gone': 'As fontes mudaram. Escolha uma de novo.',
  'remote.phone.watch-no-ffmpeg': 'Para assistir em um celular, este PC precisa do ffmpeg. Instale-o (winget install ffmpeg) e reinicie o Orbit.',
  'remote.phone.watch-unreachable': 'O Orbit não conseguiu abrir esta fonte. Tente outra.',
  'remote.phone.watch-unplayable': 'Esta fonte não tem vídeo que um celular consiga reproduzir. Tente outra.',
  'remote.phone.watch-slow': 'Esta fonte demora demais para começar. Tente outra.',
  'remote.phone.watch-hint': 'Arraste para pular para qualquer ponto. Uma parte que ainda não está pronta leva alguns segundos.',
  'remote.phone.watch-resuming': 'Retomando em {position}',
  'remote.settings.tailnet': 'Fora de casa: com o Tailscale no celular, abra {address} e pareie uma vez com um código. Adicione essa página à tela de início para usar em qualquer lugar.',
};
