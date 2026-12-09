import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "Den här säkerhetskopian är skadad eller ändrades efter att den sparades, så inget återställdes.",
  'errors.backup.newer': "Den här säkerhetskopian gjordes av en nyare Orbit. Uppdatera Orbit för att återställa den.",
  'errors.backup.snapshot': "Orbit kunde inte först spara en säkerhetskopia av dina data, så inget återställdes. Kontrollera att det finns ledigt utrymme och försök igen.",
  'settings.sign-ins.title': "Logga in igen på den här datorn",
  'settings.sign-ins.hint': "Säkerhetskopior innehåller aldrig nycklar eller lösenord. Det här var konfigurerat där säkerhetskopian gjordes, eller kan inte öppnas på den här datorn.",
  'settings.sign-ins.open': "Öppna",
  'settings.sign-ins.dismiss': "Stäng",
  'settings.sign-ins.addon': "Tillägg",
  'settings.sign-ins.tmdb': "TMDB-nyckel",
  'settings.sign-ins.rpdb': "RPDB-nyckel",
  'settings.sign-ins.stremio': "Stremio-konto",
  'settings.sign-ins.live': "Live-tv",
  'settings.sign-ins.translate': "Undertextöversättning",
};
