import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'Blokir',
  'blocked.menu.unblock': 'Buka blokir',
  'blocked.toast.blocked': '“{name}” diblokir dan tidak akan muncul di Orbit lagi.',
  'blocked.toast.unblocked': 'Blokir “{name}” dibuka.',
  'blocked.toast.full': 'Kamu sudah memblokir {count} judul, batas yang disimpan Orbit. Buka blokir beberapa untuk memblokir lagi.',
  'blocked.settings.heading': 'Judul yang diblokir',
  'blocked.settings.intro': 'Film dan serial yang diblokir tidak muncul di mana pun di Orbit: baris, rekomendasi, hasil pencarian, Lanjutkan Menonton, dan peringatan. Blokir dari menu ⋯ judulnya, atau klik kanan posternya.',
  'blocked.settings.empty': 'Tidak ada yang diblokir.',
  'blocked.settings.unblock-label': 'Buka blokir {name}',
};
