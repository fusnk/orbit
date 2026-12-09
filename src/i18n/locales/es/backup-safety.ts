import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "Esta copia de seguridad está dañada o se cambió después de guardarla, así que no se restauró nada.",
  'errors.backup.newer': "Esta copia de seguridad la hizo un Orbit más reciente. Actualiza Orbit para restaurarla.",
  'errors.backup.snapshot': "Orbit no pudo guardar primero una copia de seguridad de tus datos, así que no se restauró nada. Comprueba que haya espacio libre e inténtalo de nuevo.",
  'settings.sign-ins.title': "Vuelve a iniciar sesión en este equipo",
  'settings.sign-ins.hint': "Las copias de seguridad nunca guardan claves ni contraseñas. Esto estaba configurado donde se hizo tu copia, o no se puede abrir en este equipo.",
  'settings.sign-ins.open': "Abrir",
  'settings.sign-ins.dismiss': "Descartar",
  'settings.sign-ins.addon': "Complemento",
  'settings.sign-ins.tmdb': "Clave de TMDB",
  'settings.sign-ins.rpdb': "Clave de RPDB",
  'settings.sign-ins.stremio': "Cuenta de Stremio",
  'settings.sign-ins.live': "TV en directo",
  'settings.sign-ins.translate': "Traducción de subtítulos",
};
