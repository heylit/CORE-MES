import type { RolParcasi } from './tur.ts';

// Ortak dosyalar (`ortak-dosyalar`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const ORTAK_DOSYALAR: RolParcasi = {
  bakim: ['sayfa.ortak-dosyalar'],
  cam: ['sayfa.ortak-dosyalar'],
  depo: ['sayfa.ortak-dosyalar'],
  genel_mudur: ['sayfa.ortak-dosyalar'],
  genel_mudur_yardimcisi: ['sayfa.ortak-dosyalar'],
  guvenlik_gorevlisi: ['sayfa.ortak-dosyalar'],
  idari_isler: ['sayfa.ortak-dosyalar'],
  insan_kaynaklari: ['sayfa.ortak-dosyalar'],
  kalite: ['sayfa.ortak-dosyalar'],
  markalama_gorevlisi: ['sayfa.ortak-dosyalar'],
  mudur: ['sayfa.ortak-dosyalar'],
  muhasebe_finans: ['sayfa.ortak-dosyalar'],
  operator: ['sayfa.ortak-dosyalar'],
  planlama_muduru: ['sayfa.ortak-dosyalar'],
  planlama_proje: ['sayfa.ortak-dosyalar'],
  proses_muhendisi: ['sayfa.ortak-dosyalar'],
  satin_alma: ['sayfa.ortak-dosyalar'],
  satin_alma_muduru: ['sayfa.ortak-dosyalar'],
  satis: ['sayfa.ortak-dosyalar'],
  sevkiyat: ['sayfa.ortak-dosyalar'],
  takimhane_operatoru: ['sayfa.ortak-dosyalar'],
  tasarim: ['sayfa.ortak-dosyalar'],
  uretim_muduru: ['sayfa.ortak-dosyalar'],
  vardiya_sorumlusu: ['sayfa.ortak-dosyalar'],
};
