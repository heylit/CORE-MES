import type { RolParcasi } from './tur.ts';

// Plan Çizelgesi (`cizelge`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const CIZELGE: RolParcasi = {
  genel_mudur: ['sayfa.cizelge'],
  genel_mudur_yardimcisi: ['sayfa.cizelge'],
  mudur: ['sayfa.cizelge'],
  planlama_muduru: ['sayfa.cizelge'],
  planlama_proje: ['sayfa.cizelge'],
  uretim_muduru: ['sayfa.cizelge'],
};
