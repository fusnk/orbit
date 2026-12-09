import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': '이 휴대폰에서 보기',
  'remote.phone.play-on-pc': 'PC에서 재생',
  'remote.phone.episode-hint': '에피소드를 탭하면 이 휴대폰에서 볼 수 있어요.',
  'remote.phone.episode-line': 'S{season} · E{episode}',
  'remote.phone.sources': '소스',
  'remote.phone.sources-loading': '소스를 찾는 중…',
  'remote.phone.sources-failed': '소스를 찾지 못했어요. 다시 시도하세요.',
  'remote.phone.sources-none': '이 PC가 휴대폰으로 스트리밍할 수 있는 소스가 없어요. 토렌트와 다운로드는 Orbit에서만 재생돼요.',
  'remote.phone.watch-starting': '시작하는 중…',
  'remote.phone.watch-buffering': '불러오는 중…',
  'remote.phone.watch-tap-play': '재생을 탭해서 시작하세요.',
  'remote.phone.watch-failed': '이 소스를 재생하지 못했어요. 다른 소스를 시도하세요.',
  'remote.phone.watch-gone': '소스가 바뀌었어요. 다시 선택하세요.',
  'remote.phone.watch-no-ffmpeg': '휴대폰에서 보려면 이 PC에 ffmpeg가 필요해요. 설치한 다음(winget install ffmpeg) Orbit을 다시 시작하세요.',
  'remote.phone.watch-unreachable': 'Orbit이 이 소스를 열지 못했어요. 다른 소스를 시도하세요.',
  'remote.phone.watch-unplayable': '이 소스에는 휴대폰이 재생할 수 있는 영상이 없어요. 다른 소스를 시도하세요.',
  'remote.phone.watch-slow': '이 소스는 시작이 너무 느려요. 다른 소스를 시도하세요.',
  'remote.phone.watch-hint': '드래그해서 원하는 곳으로 이동하세요. 아직 준비되지 않은 부분은 시작하는 데 몇 초 걸려요.',
  'remote.phone.watch-resuming': '{position}부터 이어서 재생',
  'remote.settings.tailnet': '외출 중에는: 휴대폰에서 Tailscale을 켜고 {address}를 연 다음 코드로 한 번 연결하세요. 그 페이지를 홈 화면에 추가하면 어디서든 쓸 수 있어요.',
};
