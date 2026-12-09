import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "Cadangan ini rusak atau diubah setelah disimpan, jadi tidak ada yang dipulihkan.",
  'errors.backup.newer': "Cadangan ini dibuat oleh Orbit yang lebih baru. Perbarui Orbit untuk memulihkannya.",
  'errors.backup.snapshot': "Orbit tidak bisa menyimpan salinan pengaman datamu lebih dulu, jadi tidak ada yang dipulihkan. Pastikan ada ruang kosong, lalu coba lagi.",
  'settings.sign-ins.title': "Masuk lagi di komputer ini",
  'settings.sign-ins.hint': "Cadangan tidak pernah menyimpan kunci atau kata sandi. Ini disiapkan di tempat cadanganmu dibuat, atau tidak bisa dibuka di komputer ini.",
  'settings.sign-ins.open': "Buka",
  'settings.sign-ins.dismiss': "Tutup",
  'settings.sign-ins.addon': "Add-on",
  'settings.sign-ins.tmdb': "Kunci TMDB",
  'settings.sign-ins.rpdb': "Kunci RPDB",
  'settings.sign-ins.stremio': "Akun Stremio",
  'settings.sign-ins.live': "TV Langsung",
  'settings.sign-ins.translate': "Terjemahan subtitel",
};
