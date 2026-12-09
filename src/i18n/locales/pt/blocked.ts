import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'Bloquear',
  'blocked.menu.unblock': 'Desbloquear',
  'blocked.toast.blocked': '“{name}” está bloqueado e não vai mais aparecer no Orbit.',
  'blocked.toast.unblocked': '“{name}” foi desbloqueado.',
  'blocked.toast.full': 'Você bloqueou {count} títulos, o máximo que o Orbit guarda. Desbloqueie alguns para bloquear mais.',
  'blocked.settings.heading': 'Títulos bloqueados',
  'blocked.settings.intro': 'Filmes e séries bloqueados não aparecem em lugar nenhum do Orbit: fileiras, recomendações, resultados de busca, Continuar assistindo e alertas. Bloqueie um pelo menu ⋯ ou clicando com o botão direito no pôster.',
  'blocked.settings.empty': 'Nada bloqueado.',
  'blocked.settings.unblock-label': 'Desbloquear {name}',
};
