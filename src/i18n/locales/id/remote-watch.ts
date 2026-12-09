import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'Tonton di ponsel ini',
  'remote.phone.play-on-pc': 'Putar di PC',
  'remote.phone.episode-hint': 'Ketuk episode untuk menontonnya di ponsel ini.',
  'remote.phone.episode-line': 'M{season} · E{episode}',
  'remote.phone.sources': 'Sumber',
  'remote.phone.sources-loading': 'Mencari sumber…',
  'remote.phone.sources-failed': 'Tidak dapat menemukan sumber. Coba lagi.',
  'remote.phone.sources-none': 'Tidak ada sumber yang bisa dialirkan PC ini ke ponsel. Torrent dan unduhan hanya diputar di Orbit.',
  'remote.phone.watch-starting': 'Memulai…',
  'remote.phone.watch-buffering': 'Memuat…',
  'remote.phone.watch-tap-play': 'Ketuk putar untuk mulai.',
  'remote.phone.watch-failed': 'Sumber ini tidak bisa diputar. Coba yang lain.',
  'remote.phone.watch-gone': 'Sumbernya berubah. Pilih lagi.',
  'remote.phone.watch-no-ffmpeg': 'Untuk menonton di ponsel, PC ini memerlukan ffmpeg. Instal (winget install ffmpeg), lalu mulai ulang Orbit.',
  'remote.phone.watch-unreachable': 'Orbit tidak dapat membuka sumber ini. Coba yang lain.',
  'remote.phone.watch-unplayable': 'Sumber ini tidak memiliki video yang bisa diputar ponsel. Coba yang lain.',
  'remote.phone.watch-slow': 'Sumber ini terlalu lambat untuk dimulai. Coba yang lain.',
  'remote.phone.watch-hint': 'Seret untuk melompat ke mana saja. Bagian yang belum siap butuh beberapa detik untuk dimulai.',
  'remote.phone.watch-resuming': 'Melanjutkan dari {position}',
  'remote.settings.tailnet': 'Di luar rumah: dengan Tailscale di ponsel, buka {address} dan pasangkan sekali dengan kode. Tambahkan halaman itu ke Layar Utama untuk memakainya di mana saja.',
};
