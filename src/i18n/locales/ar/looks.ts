import type { looks as source } from '../en/looks';
import type { Catalog } from '../types';

/** Arabic strings for Looks (whole-app style presets). */
export const looks: Catalog<typeof source> = {
  'looks.heading': 'المظاهر',
  'looks.hint': 'اختيار واحد يغيّر شكل Orbit كله: السمة، ولافتة الصفحة الرئيسية، وصفحة العنوان، ومكان القائمة، وتخطيط المشغّل. كل ما يضبطه المظهر يبقى قابلًا للتغيير أدناه.',
  'looks.presets-label': 'المظاهر',
  'looks.name.crimson': 'Crimson',
  'looks.name.premiere': 'Premiere',
  'looks.name.glass': 'Glass',
  'looks.name.afterglow': 'Afterglow',
  'looks.name.arc': 'Orbit Arc',
  'looks.crimson-hint': 'أسود وأحمر سينمائي واحد، ولافتة بعرض النافذة، وبطاقات أفقية، وصفحة العنوان «لوحة»، ومشغّل «المسرح».',
  'looks.restore': 'استعادة إعدادي السابق',
  'looks.applied': 'طُبّق {name}.',
  'looks.restored': 'عاد إعدادك السابق.',
};
