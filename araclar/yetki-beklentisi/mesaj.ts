import type { RolParcasi } from './tur.ts';

// Mesaj (`mesaj`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const MESAJ: RolParcasi = {
  bakim: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  cam: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  depo: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  genel_mudur: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  genel_mudur_yardimcisi: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  guvenlik_gorevlisi: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  idari_isler: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  insan_kaynaklari: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  kalite: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  markalama_gorevlisi: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  mudur: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  muhasebe_finans: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  operator: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  planlama_muduru: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  planlama_proje: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  proses_muhendisi: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  satin_alma: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  satin_alma_muduru: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  satis: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  sevkiyat: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  takimhane_operatoru: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  tasarim: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  uretim_muduru: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
  vardiya_sorumlusu: ['mesaj.oku', 'mesaj.yaz', 'sayfa.mesaj'],
};
