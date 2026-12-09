import type { looks as source } from '../en/looks';
import type { Catalog } from '../types';

export const looks: Catalog<typeof source> = {
  'looks.heading': 'Стилі',
  'looks.hint': 'Один вибір змінює весь Orbit: тему, банер на Головній, сторінку фільму, розташування меню й вигляд плеєра. Усе, що задає стиль, можна змінити нижче.',
  'looks.presets-label': 'Стилі',
  // Proper names: the same in every language.
  'looks.name.crimson': 'Crimson',
  'looks.name.premiere': 'Premiere',
  'looks.name.glass': 'Glass',
  'looks.name.afterglow': 'Afterglow',
  'looks.name.arc': 'Orbit Arc',
  'looks.crimson-hint': 'Чорний і один кінематографічний червоний, банер на всю ширину, горизонтальні картки, сторінка «Панель» та плеєр «Кінотеатр».',
  'looks.restore': 'Повернути попередні налаштування',
  'looks.applied': 'Стиль {name} застосовано.',
  'looks.restored': 'Попередні налаштування повернуто.',
};
