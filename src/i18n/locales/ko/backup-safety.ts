import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "이 백업은 손상되었거나 저장된 뒤에 변경되어 아무것도 복원하지 않았어요.",
  'errors.backup.newer': "이 백업은 더 새로운 Orbit에서 만들어졌어요. 복원하려면 Orbit을 업데이트하세요.",
  'errors.backup.snapshot': "먼저 데이터의 안전 사본을 저장하지 못해 아무것도 복원하지 않았어요. 여유 공간을 확인한 뒤 다시 시도하세요.",
  'settings.sign-ins.title': "이 컴퓨터에서 다시 로그인하세요",
  'settings.sign-ins.hint': "백업에는 키나 비밀번호가 절대 들어가지 않아요. 아래 항목은 백업을 만든 곳에서 설정되었거나 이 컴퓨터에서 열 수 없어요.",
  'settings.sign-ins.open': "열기",
  'settings.sign-ins.dismiss': "닫기",
  'settings.sign-ins.addon': "애드온",
  'settings.sign-ins.tmdb': "TMDB 키",
  'settings.sign-ins.rpdb': "RPDB 키",
  'settings.sign-ins.stremio': "Stremio 계정",
  'settings.sign-ins.live': "실시간 TV",
  'settings.sign-ins.translate': "자막 번역",
};
