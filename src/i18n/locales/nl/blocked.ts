import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'Blokkeren',
  'blocked.menu.unblock': 'Deblokkeren',
  'blocked.toast.blocked': '‘{name}’ is geblokkeerd en verschijnt niet meer in Orbit.',
  'blocked.toast.unblocked': '‘{name}’ is gedeblokkeerd.',
  'blocked.toast.full': 'Je hebt {count} titels geblokkeerd, het maximum dat Orbit bewaart. Deblokkeer er een paar om meer te blokkeren.',
  'blocked.settings.heading': 'Geblokkeerde titels',
  'blocked.settings.intro': 'Geblokkeerde films en series verschijnen nergens meer in Orbit: rijen, aanbevelingen, zoekresultaten, Verder kijken en meldingen. Blokkeer er een via het ⋯-menu, of klik met rechts op de poster.',
  'blocked.settings.empty': 'Niets geblokkeerd.',
  'blocked.settings.unblock-label': '{name} deblokkeren',
};
