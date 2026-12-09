import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'Bloquer',
  'blocked.menu.unblock': 'Débloquer',
  'blocked.toast.blocked': '« {name} » est bloqué et n’apparaîtra plus dans Orbit.',
  'blocked.toast.unblocked': '« {name} » est débloqué.',
  'blocked.toast.full': 'Vous avez bloqué {count} titres, le maximum qu’Orbit conserve. Débloquez-en pour en bloquer d’autres.',
  'blocked.settings.heading': 'Titres bloqués',
  'blocked.settings.intro': 'Les films et séries bloqués n’apparaissent plus nulle part dans Orbit : rangées, recommandations, résultats de recherche, Reprendre la lecture et alertes. Bloquez-en un depuis son menu ⋯, ou d’un clic droit sur son affiche.',
  'blocked.settings.empty': 'Rien n’est bloqué.',
  'blocked.settings.unblock-label': 'Débloquer {name}',
};
