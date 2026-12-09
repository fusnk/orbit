import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'Blockieren',
  'blocked.menu.unblock': 'Freigeben',
  'blocked.toast.blocked': '„{name}“ ist blockiert und erscheint nicht mehr in Orbit.',
  'blocked.toast.unblocked': '„{name}“ ist wieder freigegeben.',
  'blocked.toast.full': 'Du hast {count} Titel blockiert, mehr behält Orbit nicht. Gib welche frei, um weitere zu blockieren.',
  'blocked.settings.heading': 'Blockierte Titel',
  'blocked.settings.intro': 'Blockierte Filme und Serien erscheinen nirgends mehr in Orbit: weder in Reihen, Empfehlungen, Suchergebnissen, Weiterschauen noch in Benachrichtigungen. Blockiere einen Titel über sein ⋯-Menü oder per Rechtsklick auf sein Poster.',
  'blocked.settings.empty': 'Nichts ist blockiert.',
  'blocked.settings.unblock-label': '{name} freigeben',
};
