import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "Ця резервна копія пошкоджена або змінена після збереження, тому нічого не відновлено.",
  'errors.backup.newer': "Цю резервну копію створила новіша версія Orbit. Оновіть Orbit, щоб її відновити.",
  'errors.backup.snapshot': "Orbit не зміг спершу зберегти запасну копію ваших даних, тому нічого не відновлено. Перевірте, чи є вільне місце, і спробуйте ще раз.",
  'settings.sign-ins.title': "Увійдіть знову на цьому комп’ютері",
  'settings.sign-ins.hint': "Резервні копії ніколи не містять ключів чи паролів. Це було налаштовано там, де створено копію, або не відкривається на цьому комп’ютері.",
  'settings.sign-ins.open': "Відкрити",
  'settings.sign-ins.dismiss': "Сховати",
  'settings.sign-ins.addon': "Доповнення",
  'settings.sign-ins.tmdb': "Ключ TMDB",
  'settings.sign-ins.rpdb': "Ключ RPDB",
  'settings.sign-ins.stremio': "Обліковий запис Stremio",
  'settings.sign-ins.live': "Пряме ТБ",
  'settings.sign-ins.translate': "Переклад субтитрів",
};
