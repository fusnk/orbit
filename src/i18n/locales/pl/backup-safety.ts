import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "Ta kopia zapasowa jest uszkodzona lub została zmieniona po zapisaniu, więc nic nie zostało przywrócone.",
  'errors.backup.newer': "Tę kopię zapasową utworzył nowszy Orbit. Zaktualizuj Orbit, aby ją przywrócić.",
  'errors.backup.snapshot': "Orbit nie mógł najpierw zapisać kopii bezpieczeństwa Twoich danych, więc nic nie zostało przywrócone. Sprawdź, czy jest wolne miejsce, i spróbuj ponownie.",
  'settings.sign-ins.title': "Zaloguj się ponownie na tym komputerze",
  'settings.sign-ins.hint': "Kopie zapasowe nigdy nie zawierają kluczy ani haseł. Te elementy były skonfigurowane tam, gdzie powstała kopia, albo nie da się ich otworzyć na tym komputerze.",
  'settings.sign-ins.open': "Otwórz",
  'settings.sign-ins.dismiss': "Odrzuć",
  'settings.sign-ins.addon': "Dodatek",
  'settings.sign-ins.tmdb': "Klucz TMDB",
  'settings.sign-ins.rpdb': "Klucz RPDB",
  'settings.sign-ins.stremio': "Konto Stremio",
  'settings.sign-ins.live': "Telewizja na żywo",
  'settings.sign-ins.translate': "Tłumaczenie napisów",
};
