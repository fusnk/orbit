import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': 'ブロック',
  'blocked.menu.unblock': 'ブロックを解除',
  'blocked.toast.blocked': '「{name}」をブロックしました。今後Orbitに表示されません。',
  'blocked.toast.unblocked': '「{name}」のブロックを解除しました。',
  'blocked.toast.full': '{count}件をブロック済みで、Orbitが保存できる上限です。さらにブロックするには、いくつか解除してください。',
  'blocked.settings.heading': 'ブロックした作品',
  'blocked.settings.intro': 'ブロックした映画やシリーズは、Orbitのどこにも表示されません（各列、おすすめ、検索結果、続きを見る、通知）。作品の⋯メニュー、またはポスターの右クリックでブロックできます。',
  'blocked.settings.empty': 'ブロックしている作品はありません。',
  'blocked.settings.unblock-label': '{name}のブロックを解除',
};
