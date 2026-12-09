import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': '屏蔽',
  'blocked.menu.unblock': '取消屏蔽',
  'blocked.toast.blocked': '已屏蔽“{name}”，它不会再出现在 Orbit 中。',
  'blocked.toast.unblocked': '已取消屏蔽“{name}”。',
  'blocked.toast.full': '你已屏蔽 {count} 部作品，这是 Orbit 能保存的上限。取消屏蔽一些后才能继续屏蔽。',
  'blocked.settings.heading': '已屏蔽的作品',
  'blocked.settings.intro': '已屏蔽的电影和剧集不会出现在 Orbit 的任何地方：各行、推荐、搜索结果、继续观看和提醒。可在作品的 ⋯ 菜单中屏蔽，或右键点击海报。',
  'blocked.settings.empty': '没有屏蔽任何作品。',
  'blocked.settings.unblock-label': '取消屏蔽{name}',
};
