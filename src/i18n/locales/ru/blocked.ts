import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'Заблокировать',
  'blocked.menu.unblock': 'Разблокировать',
  'blocked.toast.blocked': '«{name}» заблокирован и больше не появится в Orbit.',
  'blocked.toast.unblocked': '«{name}» разблокирован.',
  'blocked.toast.full': 'Вы заблокировали {count} названий — это максимум, который хранит Orbit. Разблокируйте что-нибудь, чтобы блокировать дальше.',
  'blocked.settings.heading': 'Заблокированные',
  'blocked.settings.intro': 'Заблокированные фильмы и сериалы нигде не показываются в Orbit: ни в рядах, ни в рекомендациях, ни в результатах поиска, ни в «Продолжить просмотр», ни в уведомлениях. Заблокируйте название через его меню ⋯ или правым щелчком по постеру.',
  'blocked.settings.empty': 'Ничего не заблокировано.',
  'blocked.settings.unblock-label': 'Разблокировать «{name}»',
};
