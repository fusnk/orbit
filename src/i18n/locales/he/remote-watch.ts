import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'לצפות בטלפון הזה',
  'remote.phone.play-on-pc': 'להפעיל במחשב',
  'remote.phone.episode-hint': 'הקישו על פרק כדי לצפות בו בטלפון הזה.',
  'remote.phone.episode-line': 'ע{season} · פ{episode}',
  'remote.phone.sources': 'מקורות',
  'remote.phone.sources-loading': 'מחפש מקורות…',
  'remote.phone.sources-failed': 'לא נמצאו מקורות. נסו שוב.',
  'remote.phone.sources-none': 'אין מקורות שהמחשב הזה יכול להזרים לטלפון. טורנטים והורדות מתנגנים רק ב-Orbit.',
  'remote.phone.watch-starting': 'מתחיל…',
  'remote.phone.watch-buffering': 'טוען…',
  'remote.phone.watch-tap-play': 'הקישו על הפעלה כדי להתחיל.',
  'remote.phone.watch-failed': 'המקור הזה לא התנגן. נסו מקור אחר.',
  'remote.phone.watch-gone': 'המקורות השתנו. בחרו שוב.',
  'remote.phone.watch-no-ffmpeg': 'כדי לצפות בטלפון, המחשב הזה צריך את ffmpeg. התקינו אותו (winget install ffmpeg) והפעילו מחדש את Orbit.',
  'remote.phone.watch-unreachable': 'Orbit לא הצליח לפתוח את המקור הזה. נסו מקור אחר.',
  'remote.phone.watch-unplayable': 'במקור הזה אין וידאו שטלפון יכול לנגן. נסו מקור אחר.',
  'remote.phone.watch-slow': 'המקור הזה איטי מדי בהתחלה. נסו מקור אחר.',
  'remote.phone.watch-hint': 'גררו כדי לקפוץ לכל מקום. חלק שעוד לא מוכן לוקח כמה שניות להתחיל.',
  'remote.phone.watch-resuming': 'ממשיך מ-{position}',
  'remote.settings.tailnet': 'מחוץ לבית: עם Tailscale בטלפון, פתחו את {address} וצמדו אותו פעם אחת עם קוד. הוסיפו את הדף למסך הבית כדי להשתמש בו מכל מקום.',
};
