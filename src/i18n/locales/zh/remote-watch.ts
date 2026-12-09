import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': '在这部手机上观看',
  'remote.phone.play-on-pc': '在电脑上播放',
  'remote.phone.episode-hint': '轻点一集即可在这部手机上观看。',
  'remote.phone.episode-line': '第{season}季 · 第{episode}集',
  'remote.phone.sources': '片源',
  'remote.phone.sources-loading': '正在查找片源…',
  'remote.phone.sources-failed': '找不到片源，请重试。',
  'remote.phone.sources-none': '没有这台电脑可以串流到手机的片源。种子和下载只能在 Orbit 中播放。',
  'remote.phone.watch-starting': '正在开始…',
  'remote.phone.watch-buffering': '正在加载…',
  'remote.phone.watch-tap-play': '轻点播放即可开始。',
  'remote.phone.watch-failed': '这个片源无法播放，请换一个。',
  'remote.phone.watch-gone': '片源已变化，请重新选择。',
  'remote.phone.watch-no-ffmpeg': '要在手机上观看，这台电脑需要 ffmpeg。安装它（winget install ffmpeg）后重启 Orbit。',
  'remote.phone.watch-unreachable': 'Orbit 无法打开这个片源，请换一个。',
  'remote.phone.watch-unplayable': '这个片源没有手机能播放的视频，请换一个。',
  'remote.phone.watch-slow': '这个片源启动太慢，请换一个。',
  'remote.phone.watch-hint': '拖动即可跳到任意位置。尚未准备好的部分需要几秒钟才能开始。',
  'remote.phone.watch-resuming': '从 {position} 继续',
  'remote.settings.tailnet': '不在家时：在手机上开启 Tailscale，打开 {address}，用配对码配对一次。把这个页面添加到主屏幕，随时随地都能用。',
};
