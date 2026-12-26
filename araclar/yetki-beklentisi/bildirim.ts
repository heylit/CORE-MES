import type { RolParcasi } from './tur.ts';

// Bildirim merkezi (`bildirim`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
// 4455 (19:15Z a): Onaylar ve Vekaletler sayfası onay işlemi, satın alma ayarı ya da rol yönetimi taşıyan rollerde.
export const BILDIRIM: RolParcasi = {
  bakim: ['sayfa.bildirim-merkezi'],
  cam: ['sayfa.bildirim-merkezi'],
  depo: ['sayfa.bildirim-merkezi'],
  genel_mudur: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
  genel_mudur_yardimcisi: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
  guvenlik_gorevlisi: ['sayfa.bildirim-merkezi'],
  idari_isler: ['sayfa.bildirim-merkezi'],
  insan_kaynaklari: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
  kalite: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
  markalama_gorevlisi: ['sayfa.bildirim-merkezi'],
  mudur: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
  muhasebe_finans: ['sayfa.bildirim-merkezi'],
  operator: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
  planlama_muduru: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
  planlama_proje: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
  proses_muhendisi: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
  satin_alma: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
  satin_alma_muduru: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
  satis: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
  sevkiyat: ['sayfa.bildirim-merkezi'],
  takimhane_operatoru: ['sayfa.bildirim-merkezi'],
  tasarim: ['sayfa.bildirim-merkezi'],
  uretim_muduru: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
  vardiya_sorumlusu: ['sayfa.bildirim-merkezi', 'sayfa.onaylar'],
};
