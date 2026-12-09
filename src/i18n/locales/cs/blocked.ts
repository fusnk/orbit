import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'Blokovat',
  'blocked.menu.unblock': 'Odblokovat',
  'blocked.toast.blocked': '„{name}“ je zablokováno a v Orbitu se už neobjeví.',
  'blocked.toast.unblocked': '„{name}“ je odblokováno.',
  'blocked.toast.full': 'Zablokovali jste {count} titulů, víc Orbit neuchová. Některé odblokujte, abyste mohli blokovat další.',
  'blocked.settings.heading': 'Blokované tituly',
  'blocked.settings.intro': 'Blokované filmy a seriály se v Orbitu nikde neukazují: v řadách, doporučeních, výsledcích hledání, Pokračovat ve sledování ani v upozorněních. Titul zablokujete z jeho nabídky ⋯ nebo pravým tlačítkem na plakátu.',
  'blocked.settings.empty': 'Nic není blokováno.',
  'blocked.settings.unblock-label': 'Odblokovat {name}',
};
