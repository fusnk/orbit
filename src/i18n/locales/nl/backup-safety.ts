import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "Deze back-up is beschadigd of is na het opslaan gewijzigd, dus er is niets teruggezet.",
  'errors.backup.newer': "Deze back-up is gemaakt door een nieuwere Orbit. Werk Orbit bij om hem terug te zetten.",
  'errors.backup.snapshot': "Orbit kon niet eerst een veiligheidskopie van je gegevens maken, dus er is niets teruggezet. Controleer of er vrije ruimte is en probeer het opnieuw.",
  'settings.sign-ins.title': "Opnieuw inloggen op deze computer",
  'settings.sign-ins.hint': "Back-ups bevatten nooit sleutels of wachtwoorden. Dit was ingesteld waar je back-up is gemaakt, of kan op deze computer niet worden geopend.",
  'settings.sign-ins.open': "Openen",
  'settings.sign-ins.dismiss': "Sluiten",
  'settings.sign-ins.addon': "Add-on",
  'settings.sign-ins.tmdb': "TMDB-sleutel",
  'settings.sign-ins.rpdb': "RPDB-sleutel",
  'settings.sign-ins.stremio': "Stremio-account",
  'settings.sign-ins.live': "Live tv",
  'settings.sign-ins.translate': "Ondertitelvertaling",
};
