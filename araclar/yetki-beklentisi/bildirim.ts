import type { RolParcasi } from './tur.ts';

// Bildirim merkezi (`bildirim`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const BILDIRIM: RolParcasi = {
  bakim: ['sayfa.bildirim-merkezi'],
  cam: ['sayfa.bildirim-merkezi'],
  depo: ['sayfa.bildirim-merkezi'],
  genel_mudur: ['sayfa.bildirim-merkezi'],
  genel_mudur_yardimcisi: ['sayfa.bildirim-merkezi'],
  guvenlik_gorevlisi: ['sayfa.bildirim-merkezi'],
  idari_isler: ['sayfa.bildirim-merkezi'],
  insan_kaynaklari: ['sayfa.bildirim-merkezi'],
  kalite: ['sayfa.bildirim-merkezi'],
  markalama_gorevlisi: ['sayfa.bildirim-merkezi'],
  mudur: ['sayfa.bildirim-merkezi'],
  muhasebe_finans: ['sayfa.bildirim-merkezi'],
  operator: ['sayfa.bildirim-merkezi'],
  planlama_muduru: ['sayfa.bildirim-merkezi'],
  planlama_proje: ['sayfa.bildirim-merkezi'],
  proses_muhendisi: ['sayfa.bildirim-merkezi'],
  satin_alma: ['sayfa.bildirim-merkezi'],
  satin_alma_muduru: ['sayfa.bildirim-merkezi'],
  satis: ['sayfa.bildirim-merkezi'],
  sevkiyat: ['sayfa.bildirim-merkezi'],
  takimhane_operatoru: ['sayfa.bildirim-merkezi'],
  uretim_muduru: ['sayfa.bildirim-merkezi'],
  vardiya_sorumlusu: ['sayfa.bildirim-merkezi'],
};
