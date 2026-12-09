import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'Дивитися на цьому телефоні',
  'remote.phone.play-on-pc': 'Відтворити на ПК',
  'remote.phone.episode-hint': 'Торкніться серії, щоб дивитися її на цьому телефоні.',
  'remote.phone.episode-line': 'С{season} · Е{episode}',
  'remote.phone.sources': 'Джерела',
  'remote.phone.sources-loading': 'Пошук джерел…',
  'remote.phone.sources-failed': 'Не вдалося знайти джерела. Спробуйте ще раз.',
  'remote.phone.sources-none': 'Немає джерел, які цей ПК може передати на телефон. Торенти й завантаження грають лише в Orbit.',
  'remote.phone.watch-starting': 'Запуск…',
  'remote.phone.watch-buffering': 'Завантаження…',
  'remote.phone.watch-tap-play': 'Торкніться «Відтворити», щоб почати.',
  'remote.phone.watch-failed': 'Це джерело не відтворилося. Спробуйте інше.',
  'remote.phone.watch-gone': 'Джерела змінилися. Виберіть знову.',
  'remote.phone.watch-no-ffmpeg': 'Щоб дивитися на телефоні, цьому ПК потрібен ffmpeg. Установіть його (winget install ffmpeg) і перезапустіть Orbit.',
  'remote.phone.watch-unreachable': 'Orbit не зміг відкрити це джерело. Спробуйте інше.',
  'remote.phone.watch-unplayable': 'У цьому джерелі немає відео, яке може відтворити телефон. Спробуйте інше.',
  'remote.phone.watch-slow': 'Це джерело запускається надто повільно. Спробуйте інше.',
  'remote.phone.watch-hint': 'Перетягніть, щоб перейти в будь-яке місце. Частина, яка ще не готова, запускається кілька секунд.',
  'remote.phone.watch-resuming': 'Продовження з {position}',
  'remote.settings.tailnet': 'Поза домом: з Tailscale на телефоні відкрийте {address} і один раз з’єднайте його кодом. Додайте цю сторінку на початковий екран, щоб користуватися нею будь-де.',
};
