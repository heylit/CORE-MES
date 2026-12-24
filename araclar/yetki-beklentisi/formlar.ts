import type { RolParcasi } from './tur.ts';

// Formlar (`formlar`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
// 4016: Ortak Formlar (Soru Merkezi, 30.11).
export const FORMLAR: RolParcasi = {
  bakim: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  cam: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  depo: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  genel_mudur: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur', 'formlar.onayla'],
  genel_mudur_yardimcisi: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur', 'formlar.onayla'],
  guvenlik_gorevlisi: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  idari_isler: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  insan_kaynaklari: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  kalite: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur', 'formlar.onayla'],
  markalama_gorevlisi: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  mudur: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur', 'formlar.onayla'],
  muhasebe_finans: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  operator: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  planlama_muduru: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur', 'formlar.onayla'],
  planlama_proje: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  proses_muhendisi: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  satin_alma: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  satin_alma_muduru: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur', 'formlar.onayla'],
  satis: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  sevkiyat: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  takimhane_operatoru: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  tasarim: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
  uretim_muduru: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur', 'formlar.onayla'],
  vardiya_sorumlusu: ['sayfa.formlar', 'formlar.oku', 'formlar.doldur'],
};
