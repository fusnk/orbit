import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'شاهد على هذا الهاتف',
  'remote.phone.play-on-pc': 'شغّل على الكمبيوتر',
  'remote.phone.episode-hint': 'اضغط على حلقة لمشاهدتها على هذا الهاتف.',
  'remote.phone.episode-line': 'م{season} · ح{episode}',
  'remote.phone.sources': 'المصادر',
  'remote.phone.sources-loading': 'جارٍ البحث عن مصادر…',
  'remote.phone.sources-failed': 'تعذّر العثور على مصادر. حاول مرة أخرى.',
  'remote.phone.sources-none': 'لا توجد مصادر يمكن لهذا الكمبيوتر بثها إلى هاتف. التورنت والتنزيلات تعمل في Orbit فقط.',
  'remote.phone.watch-starting': 'جارٍ البدء…',
  'remote.phone.watch-buffering': 'جارٍ التحميل…',
  'remote.phone.watch-tap-play': 'اضغط على تشغيل للبدء.',
  'remote.phone.watch-failed': 'لم يعمل هذا المصدر. جرّب مصدرًا آخر.',
  'remote.phone.watch-gone': 'تغيّرت المصادر. اختر واحدًا مرة أخرى.',
  'remote.phone.watch-no-ffmpeg': 'للمشاهدة على هاتف، يحتاج هذا الكمبيوتر إلى ffmpeg. ثبّته (winget install ffmpeg) ثم أعد تشغيل Orbit.',
  'remote.phone.watch-unreachable': 'تعذّر على Orbit فتح هذا المصدر. جرّب مصدرًا آخر.',
  'remote.phone.watch-unplayable': 'لا يحتوي هذا المصدر على فيديو يمكن للهاتف تشغيله. جرّب مصدرًا آخر.',
  'remote.phone.watch-slow': 'هذا المصدر بطيء جدًا في البدء. جرّب مصدرًا آخر.',
  'remote.phone.watch-hint': 'اسحب للانتقال إلى أي مكان. الجزء غير الجاهز بعد يحتاج بضع ثوانٍ ليبدأ.',
  'remote.phone.watch-resuming': 'متابعة من {position}',
  'remote.settings.tailnet': 'خارج المنزل: مع تشغيل Tailscale على هاتفك، افتح {address} واقرنه مرة واحدة برمز. أضف تلك الصفحة إلى الشاشة الرئيسية لاستخدامها في أي مكان.',
};
