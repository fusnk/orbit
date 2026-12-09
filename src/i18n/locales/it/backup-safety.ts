import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "Questo backup è danneggiato o è stato modificato dopo il salvataggio, quindi non è stato ripristinato nulla.",
  'errors.backup.newer': "Questo backup è stato creato da un Orbit più recente. Aggiorna Orbit per ripristinarlo.",
  'errors.backup.snapshot': "Orbit non è riuscito a salvare prima una copia di sicurezza dei tuoi dati, quindi non è stato ripristinato nulla. Controlla che ci sia spazio libero e riprova.",
  'settings.sign-ins.title': "Accedi di nuovo su questo computer",
  'settings.sign-ins.hint': "I backup non contengono mai chiavi o password. Questi elementi erano configurati dove è stato creato il backup, oppure non si possono aprire su questo computer.",
  'settings.sign-ins.open': "Apri",
  'settings.sign-ins.dismiss': "Ignora",
  'settings.sign-ins.addon': "Componente aggiuntivo",
  'settings.sign-ins.tmdb': "Chiave TMDB",
  'settings.sign-ins.rpdb': "Chiave RPDB",
  'settings.sign-ins.stremio': "Account Stremio",
  'settings.sign-ins.live': "TV in diretta",
  'settings.sign-ins.translate': "Traduzione dei sottotitoli",
};
