import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "Cette sauvegarde est endommagée ou a été modifiée après son enregistrement, rien n’a donc été restauré.",
  'errors.backup.newer': "Cette sauvegarde vient d’une version plus récente d’Orbit. Mettez Orbit à jour pour la restaurer.",
  'errors.backup.snapshot': "Orbit n’a pas pu d’abord enregistrer une copie de secours de vos données, rien n’a donc été restauré. Vérifiez qu’il reste de l’espace libre, puis réessayez.",
  'settings.sign-ins.title': "Reconnectez-vous sur cet ordinateur",
  'settings.sign-ins.hint': "Les sauvegardes ne contiennent jamais de clés ni de mots de passe. Ceci était configuré là où la sauvegarde a été faite, ou ne peut pas être ouvert sur cet ordinateur.",
  'settings.sign-ins.open': "Ouvrir",
  'settings.sign-ins.dismiss': "Ignorer",
  'settings.sign-ins.addon': "Extension",
  'settings.sign-ins.tmdb': "Clé TMDB",
  'settings.sign-ins.rpdb': "Clé RPDB",
  'settings.sign-ins.stremio': "Compte Stremio",
  'settings.sign-ins.live': "TV en direct",
  'settings.sign-ins.translate': "Traduction des sous-titres",
};
