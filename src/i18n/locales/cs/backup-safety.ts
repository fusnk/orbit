import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "Tato záloha je poškozená nebo byla po uložení změněna, proto se nic neobnovilo.",
  'errors.backup.newer': "Tuto zálohu vytvořil novější Orbit. Aktualizujte Orbit, abyste ji mohli obnovit.",
  'errors.backup.snapshot': "Orbit nemohl nejdřív uložit bezpečnostní kopii vašich dat, proto se nic neobnovilo. Zkontrolujte volné místo a zkuste to znovu.",
  'settings.sign-ins.title': "Přihlaste se znovu na tomto počítači",
  'settings.sign-ins.hint': "Zálohy nikdy neobsahují klíče ani hesla. Tohle bylo nastavené tam, kde záloha vznikla, nebo to na tomto počítači nejde otevřít.",
  'settings.sign-ins.open': "Otevřít",
  'settings.sign-ins.dismiss': "Zavřít",
  'settings.sign-ins.addon': "Doplněk",
  'settings.sign-ins.tmdb': "Klíč TMDB",
  'settings.sign-ins.rpdb': "Klíč RPDB",
  'settings.sign-ins.stremio': "Účet Stremio",
  'settings.sign-ins.live': "Živá TV",
  'settings.sign-ins.translate': "Překlad titulků",
};
