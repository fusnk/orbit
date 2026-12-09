import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'このスマホで見る',
  'remote.phone.play-on-pc': 'PCで再生',
  'remote.phone.episode-hint': 'エピソードをタップすると、このスマホで見られます。',
  'remote.phone.episode-line': 'S{season} · E{episode}',
  'remote.phone.sources': 'ソース',
  'remote.phone.sources-loading': 'ソースを探しています…',
  'remote.phone.sources-failed': 'ソースが見つかりませんでした。もう一度お試しください。',
  'remote.phone.sources-none': 'このPCがスマホに配信できるソースがありません。トレントとダウンロードはOrbitでのみ再生できます。',
  'remote.phone.watch-starting': '開始しています…',
  'remote.phone.watch-buffering': '読み込んでいます…',
  'remote.phone.watch-tap-play': '再生をタップして開始してください。',
  'remote.phone.watch-failed': 'このソースは再生できませんでした。別のソースをお試しください。',
  'remote.phone.watch-gone': 'ソースが変わりました。もう一度選んでください。',
  'remote.phone.watch-no-ffmpeg': 'スマホで見るには、このPCにffmpegが必要です。インストールして（winget install ffmpeg）Orbitを再起動してください。',
  'remote.phone.watch-unreachable': 'Orbitはこのソースを開けませんでした。別のソースをお試しください。',
  'remote.phone.watch-unplayable': 'このソースにはスマホで再生できる映像がありません。別のソースをお試しください。',
  'remote.phone.watch-slow': 'このソースは開始が遅すぎます。別のソースをお試しください。',
  'remote.phone.watch-hint': 'ドラッグして好きな位置へ移動できます。まだ準備できていない部分は開始まで数秒かかります。',
  'remote.phone.watch-resuming': '{position}から再開',
  'remote.settings.tailnet': '外出先から：スマホでTailscaleをオンにして {address} を開き、コードで一度ペアリングします。そのページをホーム画面に追加すれば、どこでも使えます。',
};
