import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "הגיבוי הזה פגום או שונה אחרי שנשמר, ולכן שום דבר לא שוחזר.",
  'errors.backup.newer': "הגיבוי הזה נוצר בגרסה חדשה יותר של Orbit. יש לעדכן את Orbit כדי לשחזר אותו.",
  'errors.backup.snapshot': "Orbit לא הצליח לשמור קודם עותק ביטחון של הנתונים שלך, ולכן שום דבר לא שוחזר. כדאי לוודא שיש מקום פנוי ולנסות שוב.",
  'settings.sign-ins.title': "התחברות מחדש במחשב הזה",
  'settings.sign-ins.hint': "גיבויים אף פעם לא כוללים מפתחות או סיסמאות. הפריטים האלה הוגדרו במקום שבו נוצר הגיבוי, או שאי אפשר לפתוח אותם במחשב הזה.",
  'settings.sign-ins.open': "פתיחה",
  'settings.sign-ins.dismiss': "סגירה",
  'settings.sign-ins.addon': "תוסף",
  'settings.sign-ins.tmdb': "מפתח TMDB",
  'settings.sign-ins.rpdb': "מפתח RPDB",
  'settings.sign-ins.stremio': "חשבון Stremio",
  'settings.sign-ins.live': "טלוויזיה חיה",
  'settings.sign-ins.translate': "תרגום כתוביות",
};
