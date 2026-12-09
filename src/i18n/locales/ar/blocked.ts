import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'حظر',
  'blocked.menu.unblock': 'إلغاء الحظر',
  'blocked.toast.blocked': 'تم حظر «{name}» ولن يظهر في Orbit مجددًا.',
  'blocked.toast.unblocked': 'تم إلغاء حظر «{name}».',
  'blocked.toast.full': 'حظرت {count} عنوانًا، وهو أقصى ما يحتفظ به Orbit. ألغِ حظر بعضها لتحظر المزيد.',
  'blocked.settings.heading': 'العناوين المحظورة',
  'blocked.settings.intro': 'لا تظهر الأفلام والمسلسلات المحظورة في أي مكان في Orbit: الصفوف والاقتراحات ونتائج البحث ومتابعة المشاهدة والتنبيهات. احظر عنوانًا من قائمة ⋯ الخاصة به أو بالنقر بزر الفأرة الأيمن على ملصقه.',
  'blocked.settings.empty': 'لا يوجد شيء محظور.',
  'blocked.settings.unblock-label': 'إلغاء حظر {name}',
};
