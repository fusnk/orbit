import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "此备份已损坏或在保存后被修改，因此没有恢复任何内容。",
  'errors.backup.newer': "此备份由更新版本的 Orbit 创建。请更新 Orbit 后再恢复。",
  'errors.backup.snapshot': "Orbit 未能先保存一份数据安全副本，因此没有恢复任何内容。请检查可用空间后重试。",
  'settings.sign-ins.title': "在这台电脑上重新登录",
  'settings.sign-ins.hint': "备份从不包含密钥或密码。以下内容是在创建备份的设备上设置的，或在这台电脑上无法打开。",
  'settings.sign-ins.open': "打开",
  'settings.sign-ins.dismiss': "关闭",
  'settings.sign-ins.addon': "插件",
  'settings.sign-ins.tmdb': "TMDB 密钥",
  'settings.sign-ins.rpdb': "RPDB 密钥",
  'settings.sign-ins.stremio': "Stremio 账户",
  'settings.sign-ins.live': "直播电视",
  'settings.sign-ins.translate': "字幕翻译",
};
