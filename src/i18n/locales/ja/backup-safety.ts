import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "このバックアップは壊れているか、保存後に変更されているため、何も復元されませんでした。",
  'errors.backup.newer': "このバックアップは新しいバージョンのOrbitで作られました。復元するにはOrbitを更新してください。",
  'errors.backup.snapshot': "先にデータの安全用コピーを保存できなかったため、何も復元されませんでした。空き容量を確認して、もう一度お試しください。",
  'settings.sign-ins.title': "このコンピューターでもう一度サインイン",
  'settings.sign-ins.hint': "バックアップにキーやパスワードは含まれません。以下はバックアップを作った環境で設定されていたか、このコンピューターでは開けないものです。",
  'settings.sign-ins.open': "開く",
  'settings.sign-ins.dismiss': "閉じる",
  'settings.sign-ins.addon': "アドオン",
  'settings.sign-ins.tmdb': "TMDBキー",
  'settings.sign-ins.rpdb': "RPDBキー",
  'settings.sign-ins.stremio': "Stremioアカウント",
  'settings.sign-ins.live': "ライブTV",
  'settings.sign-ins.translate': "字幕の翻訳",
};
