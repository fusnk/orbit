import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'Bloquear',
  'blocked.menu.unblock': 'Desbloquear',
  'blocked.toast.blocked': '«{name}» está bloqueado y no volverá a aparecer en Orbit.',
  'blocked.toast.unblocked': '«{name}» está desbloqueado.',
  'blocked.toast.full': 'Has bloqueado {count} títulos, el máximo que guarda Orbit. Desbloquea alguno para bloquear más.',
  'blocked.settings.heading': 'Títulos bloqueados',
  'blocked.settings.intro': 'Las películas y series bloqueadas no aparecen en ninguna parte de Orbit: filas, recomendaciones, resultados de búsqueda, Seguir viendo y alertas. Bloquea una desde su menú ⋯ o con clic derecho en su póster.',
  'blocked.settings.empty': 'No hay nada bloqueado.',
  'blocked.settings.unblock-label': 'Desbloquear {name}',
};
