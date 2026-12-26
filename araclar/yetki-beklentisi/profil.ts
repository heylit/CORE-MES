import type { RolParcasi } from './tur.ts';

// Profil ve şikayet, istek, öneri (`profil`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const PROFIL: RolParcasi = {
  bakim: ['sayfa.profil'],
  cam: ['sayfa.profil'],
  depo: ['sayfa.profil'],
  genel_mudur: [
    'profil.geri-bildirim-kategori-yaz', 'profil.geri-bildirim-oku', 'profil.geri-bildirim-yanitla', 'sayfa.geri-bildirim', 'sayfa.profil',
  ],
  genel_mudur_yardimcisi: [
    'profil.geri-bildirim-kategori-yaz', 'profil.geri-bildirim-oku', 'profil.geri-bildirim-yanitla', 'sayfa.geri-bildirim', 'sayfa.profil',
  ],
  guvenlik_gorevlisi: ['sayfa.profil'],
  idari_isler: ['sayfa.profil'],
  insan_kaynaklari: [
    'profil.geri-bildirim-kategori-yaz', 'profil.geri-bildirim-oku', 'profil.geri-bildirim-yanitla', 'sayfa.geri-bildirim', 'sayfa.profil',
  ],
  kalite: ['sayfa.profil'],
  markalama_gorevlisi: ['sayfa.profil'],
  mudur: ['profil.geri-bildirim-kategori-yaz', 'profil.geri-bildirim-oku', 'profil.geri-bildirim-yanitla', 'sayfa.geri-bildirim', 'sayfa.profil'],
  muhasebe_finans: ['sayfa.profil'],
  operator: ['sayfa.profil'],
  planlama_muduru: ['sayfa.profil'],
  planlama_proje: ['sayfa.profil'],
  proses_muhendisi: ['sayfa.profil'],
  satin_alma: ['sayfa.profil'],
  satin_alma_muduru: ['sayfa.profil'],
  satis: ['sayfa.profil'],
  sevkiyat: ['sayfa.profil'],
  takimhane_operatoru: ['sayfa.profil'],
  tasarim: ['sayfa.profil'],
  uretim_muduru: ['sayfa.profil'],
  vardiya_sorumlusu: ['sayfa.profil'],
};
