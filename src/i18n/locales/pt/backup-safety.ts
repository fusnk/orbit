import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "Esta cópia de segurança está danificada ou foi alterada depois de ser guardada, por isso nada foi restaurado.",
  'errors.backup.newer': "Esta cópia de segurança foi feita por um Orbit mais recente. Atualize o Orbit para a restaurar.",
  'errors.backup.snapshot': "O Orbit não conseguiu guardar primeiro uma cópia de segurança dos seus dados, por isso nada foi restaurado. Verifique se há espaço livre e tente de novo.",
  'settings.sign-ins.title': "Inicie sessão de novo neste computador",
  'settings.sign-ins.hint': "As cópias de segurança nunca guardam chaves nem palavras-passe. Isto estava configurado onde a cópia foi feita, ou não pode ser aberto neste computador.",
  'settings.sign-ins.open': "Abrir",
  'settings.sign-ins.dismiss': "Dispensar",
  'settings.sign-ins.addon': "Complemento",
  'settings.sign-ins.tmdb': "Chave do TMDB",
  'settings.sign-ins.rpdb': "Chave do RPDB",
  'settings.sign-ins.stremio': "Conta Stremio",
  'settings.sign-ins.live': "TV em direto",
  'settings.sign-ins.translate': "Tradução de legendas",
};
