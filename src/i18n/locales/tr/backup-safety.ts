import type { backupSafety as source } from '../en/backup-safety';
import type { Catalog } from '../types';

export const backupSafety: Catalog<typeof source> = {
  'errors.backup.damaged': "Bu yedek bozuk ya da kaydedildikten sonra değiştirilmiş, bu yüzden hiçbir şey geri yüklenmedi.",
  'errors.backup.newer': "Bu yedek daha yeni bir Orbit ile oluşturulmuş. Geri yüklemek için Orbit’i güncelleyin.",
  'errors.backup.snapshot': "Orbit önce verilerinizin güvenlik kopyasını kaydedemedi, bu yüzden hiçbir şey geri yüklenmedi. Boş alan olduğunu kontrol edip yeniden deneyin.",
  'settings.sign-ins.title': "Bu bilgisayarda yeniden oturum açın",
  'settings.sign-ins.hint': "Yedekler asla anahtar veya parola içermez. Bunlar yedeğin oluşturulduğu yerde ayarlanmıştı ya da bu bilgisayarda açılamıyor.",
  'settings.sign-ins.open': "Aç",
  'settings.sign-ins.dismiss': "Kapat",
  'settings.sign-ins.addon': "Eklenti",
  'settings.sign-ins.tmdb': "TMDB anahtarı",
  'settings.sign-ins.rpdb': "RPDB anahtarı",
  'settings.sign-ins.stremio': "Stremio hesabı",
  'settings.sign-ins.live': "Canlı TV",
  'settings.sign-ins.translate': "Altyazı çevirisi",
};
