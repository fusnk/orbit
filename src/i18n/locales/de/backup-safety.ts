import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "Diese Sicherung ist beschädigt oder wurde nach dem Speichern verändert, daher wurde nichts wiederhergestellt.",
  'errors.backup.newer': "Diese Sicherung stammt aus einer neueren Orbit-Version. Aktualisiere Orbit, um sie wiederherzustellen.",
  'errors.backup.snapshot': "Orbit konnte vorher keine Sicherheitskopie deiner Daten speichern, daher wurde nichts wiederhergestellt. Prüfe, ob genug Speicherplatz frei ist, und versuche es erneut.",
  'settings.sign-ins.title': "Auf diesem Computer erneut anmelden",
  'settings.sign-ins.hint': "Sicherungen enthalten nie Schlüssel oder Passwörter. Das hier war dort eingerichtet, wo die Sicherung erstellt wurde, oder lässt sich auf diesem Computer nicht öffnen.",
  'settings.sign-ins.open': "Öffnen",
  'settings.sign-ins.dismiss': "Ausblenden",
  'settings.sign-ins.addon': "Add-on",
  'settings.sign-ins.tmdb': "TMDB-Schlüssel",
  'settings.sign-ins.rpdb': "RPDB-Schlüssel",
  'settings.sign-ins.stremio': "Stremio-Konto",
  'settings.sign-ins.live': "Live-TV",
  'settings.sign-ins.translate': "Untertitel-Übersetzung",
};
