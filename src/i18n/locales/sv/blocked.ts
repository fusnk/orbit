import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'Blockera',
  'blocked.menu.unblock': 'Avblockera',
  'blocked.toast.blocked': '”{name}” är blockerad och visas inte i Orbit igen.',
  'blocked.toast.unblocked': '”{name}” är inte längre blockerad.',
  'blocked.toast.full': 'Du har blockerat {count} titlar, det mesta Orbit sparar. Avblockera några för att blockera fler.',
  'blocked.settings.heading': 'Blockerade titlar',
  'blocked.settings.intro': 'Blockerade filmer och serier visas ingenstans i Orbit: rader, rekommendationer, sökresultat, Fortsätt titta och aviseringar. Blockera en från dess ⋯-meny, eller högerklicka på affischen.',
  'blocked.settings.empty': 'Inget är blockerat.',
  'blocked.settings.unblock-label': 'Avblockera {name}',
};
