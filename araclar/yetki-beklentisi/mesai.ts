import type { RolParcasi } from './tur.ts';

// Günlük Mesai (`mesai`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const MESAI: RolParcasi = {
  genel_mudur: ['sayfa.mesai'],
  genel_mudur_yardimcisi: ['sayfa.mesai'],
  idari_isler: ['sayfa.mesai'],
  insan_kaynaklari: ['sayfa.mesai'],
  mudur: ['sayfa.mesai'],
  planlama_muduru: ['sayfa.mesai'],
  planlama_proje: ['sayfa.mesai'],
  uretim_muduru: ['sayfa.mesai'],
};
