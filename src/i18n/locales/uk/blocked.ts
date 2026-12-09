import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'Заблокувати',
  'blocked.menu.unblock': 'Розблокувати',
  'blocked.toast.blocked': '«{name}» заблоковано, і воно більше не з’явиться в Orbit.',
  'blocked.toast.unblocked': '«{name}» розблоковано.',
  'blocked.toast.full': 'Ви заблокували {count} назв — це максимум, який зберігає Orbit. Розблокуйте щось, щоб блокувати далі.',
  'blocked.settings.heading': 'Заблоковані',
  'blocked.settings.intro': 'Заблоковані фільми й серіали ніде не показуються в Orbit: ні в рядах, ні в рекомендаціях, ні в результатах пошуку, ні в «Продовжити перегляд», ні в сповіщеннях. Заблокуйте назву через її меню ⋯ або клацанням правою кнопкою по постеру.',
  'blocked.settings.empty': 'Нічого не заблоковано.',
  'blocked.settings.unblock-label': 'Розблокувати «{name}»',
};
