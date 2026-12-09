import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'חסימה',
  'blocked.menu.unblock': 'ביטול חסימה',
  'blocked.toast.blocked': '“{name}” נחסם ולא יופיע שוב ב-Orbit.',
  'blocked.toast.unblocked': 'החסימה של “{name}” בוטלה.',
  'blocked.toast.full': 'חסמת {count} כותרים, המקסימום ש-Orbit שומר. אפשר לבטל חסימה של כמה כדי לחסום עוד.',
  'blocked.settings.heading': 'כותרים חסומים',
  'blocked.settings.intro': 'סרטים וסדרות חסומים לא מופיעים בשום מקום ב-Orbit: שורות, המלצות, תוצאות חיפוש, המשך צפייה והתראות. אפשר לחסום כותר מתפריט ⋯ שלו, או בלחיצה ימנית על הפוסטר.',
  'blocked.settings.empty': 'אין כותרים חסומים.',
  'blocked.settings.unblock-label': 'ביטול החסימה של {name}',
};
