import type { RolParcasi } from './tur.ts';

// İmza yetkileri (`imza-yetkileri`): bilgi sayfası bütün rollere açıktır (4674 a). Yalnız kullanıcı kararıyla değişir.
export const IMZA_YETKILERI: RolParcasi = {
  bakim: ['sayfa.imza-yetkileri'],
  cam: ['sayfa.imza-yetkileri'],
  depo: ['sayfa.imza-yetkileri'],
  genel_mudur: ['sayfa.imza-yetkileri'],
  genel_mudur_yardimcisi: ['sayfa.imza-yetkileri'],
  guvenlik_gorevlisi: ['sayfa.imza-yetkileri'],
  idari_isler: ['sayfa.imza-yetkileri'],
  insan_kaynaklari: ['sayfa.imza-yetkileri'],
  kalite: ['sayfa.imza-yetkileri'],
  markalama_gorevlisi: ['sayfa.imza-yetkileri'],
  mudur: ['sayfa.imza-yetkileri'],
  muhasebe_finans: ['sayfa.imza-yetkileri'],
  operator: ['sayfa.imza-yetkileri'],
  planlama_muduru: ['sayfa.imza-yetkileri'],
  planlama_proje: ['sayfa.imza-yetkileri'],
  proses_muhendisi: ['sayfa.imza-yetkileri'],
  satin_alma: ['sayfa.imza-yetkileri'],
  satin_alma_muduru: ['sayfa.imza-yetkileri'],
  satis: ['sayfa.imza-yetkileri'],
  sevkiyat: ['sayfa.imza-yetkileri'],
  takimhane_operatoru: ['sayfa.imza-yetkileri'],
  tasarim: ['sayfa.imza-yetkileri'],
  uretim_muduru: ['sayfa.imza-yetkileri'],
  vardiya_sorumlusu: ['sayfa.imza-yetkileri'],
};
