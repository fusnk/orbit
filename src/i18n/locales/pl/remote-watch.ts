import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'Oglądaj na tym telefonie',
  'remote.phone.play-on-pc': 'Odtwórz na PC',
  'remote.phone.episode-hint': 'Stuknij odcinek, aby obejrzeć go na tym telefonie.',
  'remote.phone.episode-line': 'S{season} · O{episode}',
  'remote.phone.sources': 'Źródła',
  'remote.phone.sources-loading': 'Szukanie źródeł…',
  'remote.phone.sources-failed': 'Nie znaleziono źródeł. Spróbuj ponownie.',
  'remote.phone.sources-none': 'Brak źródeł, które ten komputer może przesłać na telefon. Torrenty i pobrane pliki działają tylko w Orbit.',
  'remote.phone.watch-starting': 'Uruchamianie…',
  'remote.phone.watch-buffering': 'Ładowanie…',
  'remote.phone.watch-tap-play': 'Stuknij odtwarzanie, aby zacząć.',
  'remote.phone.watch-failed': 'To źródło się nie odtworzyło. Wybierz inne.',
  'remote.phone.watch-gone': 'Źródła się zmieniły. Wybierz ponownie.',
  'remote.phone.watch-no-ffmpeg': 'Aby oglądać na telefonie, ten komputer potrzebuje ffmpeg. Zainstaluj go (winget install ffmpeg) i uruchom Orbit ponownie.',
  'remote.phone.watch-unreachable': 'Orbit nie mógł otworzyć tego źródła. Wybierz inne.',
  'remote.phone.watch-unplayable': 'To źródło nie ma wideo, które telefon może odtworzyć. Wybierz inne.',
  'remote.phone.watch-slow': 'To źródło startuje zbyt wolno. Wybierz inne.',
  'remote.phone.watch-hint': 'Przeciągnij, aby przeskoczyć w dowolne miejsce. Fragment, który nie jest jeszcze gotowy, startuje kilka sekund.',
  'remote.phone.watch-resuming': 'Wznawianie od {position}',
  'remote.settings.tailnet': 'Poza domem: z Tailscale na telefonie otwórz {address} i sparuj go raz kodem. Dodaj tę stronę do ekranu głównego, aby używać jej wszędzie.',
};
