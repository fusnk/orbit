import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'Bu telefonda izle',
  'remote.phone.play-on-pc': 'PC’de oynat',
  'remote.phone.episode-hint': 'Bu telefonda izlemek için bir bölüme dokun.',
  'remote.phone.episode-line': 'S{season} · B{episode}',
  'remote.phone.sources': 'Kaynaklar',
  'remote.phone.sources-loading': 'Kaynaklar aranıyor…',
  'remote.phone.sources-failed': 'Kaynak bulunamadı. Tekrar dene.',
  'remote.phone.sources-none': 'Bu bilgisayarın telefona aktarabileceği kaynak yok. Torrentler ve indirmeler yalnızca Orbit’te oynar.',
  'remote.phone.watch-starting': 'Başlatılıyor…',
  'remote.phone.watch-buffering': 'Yükleniyor…',
  'remote.phone.watch-tap-play': 'Başlatmak için oynat’a dokun.',
  'remote.phone.watch-failed': 'Bu kaynak oynatılamadı. Başka birini dene.',
  'remote.phone.watch-gone': 'Kaynaklar değişti. Yeniden birini seç.',
  'remote.phone.watch-no-ffmpeg': 'Telefonda izlemek için bu bilgisayarda ffmpeg gerekir. Kur (winget install ffmpeg) ve Orbit’i yeniden başlat.',
  'remote.phone.watch-unreachable': 'Orbit bu kaynağı açamadı. Başka birini dene.',
  'remote.phone.watch-unplayable': 'Bu kaynakta telefonun oynatabileceği bir video yok. Başka birini dene.',
  'remote.phone.watch-slow': 'Bu kaynak çok yavaş başlıyor. Başka birini dene.',
  'remote.phone.watch-hint': 'İstediğin yere atlamak için sürükle. Henüz hazır olmayan bir kısmın başlaması birkaç saniye sürer.',
  'remote.phone.watch-resuming': '{position} konumundan devam ediliyor',
  'remote.settings.tailnet': 'Evden uzakta: telefonunda Tailscale açıkken {address} adresini aç ve bir kez kodla eşleştir. Her yerde kullanmak için o sayfayı ana ekrana ekle.',
};
