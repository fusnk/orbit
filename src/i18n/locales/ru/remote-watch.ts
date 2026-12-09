import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'Смотреть на этом телефоне',
  'remote.phone.play-on-pc': 'Воспроизвести на ПК',
  'remote.phone.episode-hint': 'Нажмите на серию, чтобы смотреть её на этом телефоне.',
  'remote.phone.episode-line': 'С{season} · Э{episode}',
  'remote.phone.sources': 'Источники',
  'remote.phone.sources-loading': 'Поиск источников…',
  'remote.phone.sources-failed': 'Не удалось найти источники. Попробуйте ещё раз.',
  'remote.phone.sources-none': 'Нет источников, которые этот ПК может передать на телефон. Торренты и загрузки играют только в Orbit.',
  'remote.phone.watch-starting': 'Запуск…',
  'remote.phone.watch-buffering': 'Загрузка…',
  'remote.phone.watch-tap-play': 'Нажмите «Воспроизвести», чтобы начать.',
  'remote.phone.watch-failed': 'Этот источник не воспроизвёлся. Попробуйте другой.',
  'remote.phone.watch-gone': 'Источники изменились. Выберите снова.',
  'remote.phone.watch-no-ffmpeg': 'Чтобы смотреть на телефоне, этому ПК нужен ffmpeg. Установите его (winget install ffmpeg) и перезапустите Orbit.',
  'remote.phone.watch-unreachable': 'Orbit не смог открыть этот источник. Попробуйте другой.',
  'remote.phone.watch-unplayable': 'В этом источнике нет видео, которое может воспроизвести телефон. Попробуйте другой.',
  'remote.phone.watch-slow': 'Этот источник запускается слишком медленно. Попробуйте другой.',
  'remote.phone.watch-hint': 'Перетащите, чтобы перейти в любое место. Часть, которая ещё не готова, запускается несколько секунд.',
  'remote.phone.watch-resuming': 'Продолжение с {position}',
  'remote.settings.tailnet': 'Вне дома: с Tailscale на телефоне откройте {address} и один раз свяжите его кодом. Добавьте эту страницу на экран «Домой», чтобы пользоваться ею где угодно.',
};
