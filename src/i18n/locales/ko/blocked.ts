import type { blocked as source } from '../en/blocked';
import type { Catalog } from '../types';

export const blocked: Catalog<typeof source> = {
  'blocked.menu.block': '차단',
  'blocked.menu.unblock': '차단 해제',
  'blocked.toast.blocked': '“{name}”을(를) 차단했어요. 이제 Orbit에 표시되지 않아요.',
  'blocked.toast.unblocked': '“{name}”의 차단을 해제했어요.',
  'blocked.toast.full': '{count}개 작품을 차단했어요. Orbit이 저장할 수 있는 최대치예요. 더 차단하려면 일부를 해제하세요.',
  'blocked.settings.heading': '차단한 작품',
  'blocked.settings.intro': '차단한 영화와 시리즈는 Orbit 어디에도 표시되지 않아요: 행, 추천, 검색 결과, 이어서 보기, 알림. 작품의 ⋯ 메뉴나 포스터를 마우스 오른쪽 버튼으로 클릭해 차단하세요.',
  'blocked.settings.empty': '차단한 작품이 없어요.',
  'blocked.settings.unblock-label': '{name} 차단 해제',
};
