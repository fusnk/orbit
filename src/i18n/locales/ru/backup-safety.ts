import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "Эта резервная копия повреждена или была изменена после сохранения, поэтому ничего не восстановлено.",
  'errors.backup.newer': "Эта резервная копия создана более новой версией Orbit. Обновите Orbit, чтобы восстановить её.",
  'errors.backup.snapshot': "Orbit не смог сначала сохранить страховочную копию ваших данных, поэтому ничего не восстановлено. Проверьте, есть ли свободное место, и попробуйте ещё раз.",
  'settings.sign-ins.title': "Войдите снова на этом компьютере",
  'settings.sign-ins.hint': "Резервные копии никогда не содержат ключей и паролей. Это было настроено там, где создана копия, или не открывается на этом компьютере.",
  'settings.sign-ins.open': "Открыть",
  'settings.sign-ins.dismiss': "Скрыть",
  'settings.sign-ins.addon': "Дополнение",
  'settings.sign-ins.tmdb': "Ключ TMDB",
  'settings.sign-ins.rpdb': "Ключ RPDB",
  'settings.sign-ins.stremio': "Аккаунт Stremio",
  'settings.sign-ins.live': "Прямой эфир",
  'settings.sign-ins.translate': "Перевод субтитров",
};
