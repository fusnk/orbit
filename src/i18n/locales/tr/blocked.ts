import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'Engelle',
  'blocked.menu.unblock': 'Engeli kaldır',
  'blocked.toast.blocked': '“{name}” engellendi ve Orbit’te bir daha görünmeyecek.',
  'blocked.toast.unblocked': '“{name}” için engel kaldırıldı.',
  'blocked.toast.full': '{count} yapım engelledin, Orbit’in tuttuğu en fazla sayı bu. Daha fazlasını engellemek için bazılarının engelini kaldır.',
  'blocked.settings.heading': 'Engellenen yapımlar',
  'blocked.settings.intro': 'Engellenen film ve diziler Orbit’te hiçbir yerde görünmez: satırlar, öneriler, arama sonuçları, İzlemeye Devam Et ve bildirimler. Bir yapımı ⋯ menüsünden ya da afişine sağ tıklayarak engelle.',
  'blocked.settings.empty': 'Engellenen bir şey yok.',
  'blocked.settings.unblock-label': '{name} için engeli kaldır',
};
