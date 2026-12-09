import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'Blocca',
  'blocked.menu.unblock': 'Sblocca',
  'blocked.toast.blocked': '“{name}” è bloccato e non apparirà più in Orbit.',
  'blocked.toast.unblocked': '“{name}” è sbloccato.',
  'blocked.toast.full': 'Hai bloccato {count} titoli, il massimo che Orbit conserva. Sbloccane qualcuno per bloccarne altri.',
  'blocked.settings.heading': 'Titoli bloccati',
  'blocked.settings.intro': 'Film e serie bloccati non appaiono più da nessuna parte in Orbit: righe, consigli, risultati di ricerca, Continua a guardare e avvisi. Blocca un titolo dal suo menu ⋯ o con clic destro sulla locandina.',
  'blocked.settings.empty': 'Nessun titolo bloccato.',
  'blocked.settings.unblock-label': 'Sblocca {name}',
};
