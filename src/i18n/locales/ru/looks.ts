import type { looks as source } from '../en/looks';
import type { Catalog } from '../types';

export const looks: Catalog<typeof source> = {
  'looks.heading': 'Стили',
  'looks.hint': 'Один выбор меняет весь Orbit: тему, баннер на Главной, страницу фильма, место меню и вид плеера. Всё, что задаёт стиль, можно изменить ниже.',
  'looks.presets-label': 'Стили',
  // Proper names: the same in every language.
  'looks.name.crimson': 'Crimson',
  'looks.name.premiere': 'Premiere',
  'looks.name.glass': 'Glass',
  'looks.name.afterglow': 'Afterglow',
  'looks.name.arc': 'Orbit Arc',
  'looks.crimson-hint': 'Чёрный и один кинематографичный красный, баннер во всю ширину, горизонтальные карточки, страница «Панель» и плеер «Кинотеатр».',
  'looks.restore': 'Вернуть прежние настройки',
  'looks.applied': 'Стиль {name} применён.',
  'looks.restored': 'Прежние настройки возвращены.',
};
