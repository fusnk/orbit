import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "هذه النسخة الاحتياطية تالفة أو تغيّرت بعد حفظها، لذلك لم تتم استعادة أي شيء.",
  'errors.backup.newer': "أُنشئت هذه النسخة الاحتياطية بإصدار أحدث من Orbit. حدّث Orbit لاستعادتها.",
  'errors.backup.snapshot': "تعذّر على Orbit حفظ نسخة أمان من بياناتك أولًا، لذلك لم تتم استعادة أي شيء. تحقق من وجود مساحة فارغة ثم أعد المحاولة.",
  'settings.sign-ins.title': "سجّل الدخول مجددًا على هذا الكمبيوتر",
  'settings.sign-ins.hint': "لا تحتوي النسخ الاحتياطية أبدًا على مفاتيح أو كلمات مرور. هذه العناصر كانت مُعدّة حيث أُنشئت النسخة الاحتياطية، أو لا يمكن فتحها على هذا الكمبيوتر.",
  'settings.sign-ins.open': "فتح",
  'settings.sign-ins.dismiss': "إخفاء",
  'settings.sign-ins.addon': "إضافة",
  'settings.sign-ins.tmdb': "مفتاح TMDB",
  'settings.sign-ins.rpdb': "مفتاح RPDB",
  'settings.sign-ins.stremio': "حساب Stremio",
  'settings.sign-ins.live': "البث المباشر",
  'settings.sign-ins.translate': "ترجمة النصوص المصاحبة",
};
