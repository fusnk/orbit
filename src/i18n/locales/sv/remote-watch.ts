import type { remoteWatch as source } from '../en/remote-watch';
import type { Catalog } from '../types';

export const remoteWatch: Catalog<typeof source> = {
  'remote.phone.watch-here': 'Titta på den här telefonen',
  'remote.phone.play-on-pc': 'Spela på datorn',
  'remote.phone.episode-hint': 'Tryck på ett avsnitt för att titta på det på den här telefonen.',
  'remote.phone.episode-line': 'S{season} · A{episode}',
  'remote.phone.sources': 'Källor',
  'remote.phone.sources-loading': 'Söker källor…',
  'remote.phone.sources-failed': 'Hittade inga källor. Försök igen.',
  'remote.phone.sources-none': 'Inga källor som den här datorn kan strömma till en telefon. Torrenter och nedladdningar spelas bara i Orbit.',
  'remote.phone.watch-starting': 'Startar…',
  'remote.phone.watch-buffering': 'Läser in…',
  'remote.phone.watch-tap-play': 'Tryck på spela för att börja.',
  'remote.phone.watch-failed': 'Den här källan gick inte att spela. Prova en annan.',
  'remote.phone.watch-gone': 'Källorna har ändrats. Välj en igen.',
  'remote.phone.watch-no-ffmpeg': 'För att titta på en telefon behöver den här datorn ffmpeg. Installera det (winget install ffmpeg) och starta om Orbit.',
  'remote.phone.watch-unreachable': 'Orbit kunde inte öppna den här källan. Prova en annan.',
  'remote.phone.watch-unplayable': 'Den här källan har ingen video som en telefon kan spela. Prova en annan.',
  'remote.phone.watch-slow': 'Den här källan startar för långsamt. Prova en annan.',
  'remote.phone.watch-hint': 'Dra för att hoppa var som helst. En del som inte är klar än tar några sekunder att starta.',
  'remote.phone.watch-resuming': 'Fortsätter från {position}',
  'remote.settings.tailnet': 'Hemifrån: med Tailscale på telefonen öppnar du {address} och parkopplar den en gång med en kod. Lägg sidan på hemskärmen för att använda den var som helst.',
};
