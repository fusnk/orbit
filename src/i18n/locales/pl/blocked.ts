import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'Zablokuj',
  'blocked.menu.unblock': 'Odblokuj',
  'blocked.toast.blocked': '„{name}” jest zablokowany i nie pojawi się już w Orbit.',
  'blocked.toast.unblocked': '„{name}” jest odblokowany.',
  'blocked.toast.full': 'Zablokowano {count} tytułów, najwięcej, ile Orbit przechowuje. Odblokuj kilka, aby blokować kolejne.',
  'blocked.settings.heading': 'Zablokowane tytuły',
  'blocked.settings.intro': 'Zablokowane filmy i seriale nie pojawiają się nigdzie w Orbit: w rzędach, poleceniach, wynikach wyszukiwania, Oglądaj dalej ani w alertach. Zablokuj tytuł z jego menu ⋯ albo kliknij plakat prawym przyciskiem.',
  'blocked.settings.empty': 'Nic nie jest zablokowane.',
  'blocked.settings.unblock-label': 'Odblokuj {name}',
};
