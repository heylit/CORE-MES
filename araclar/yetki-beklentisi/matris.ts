import type { RolParcasi } from './tur.ts';

// Plan Matrisi (`matris`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const MATRIS: RolParcasi = {
  genel_mudur: ['sayfa.matris'],
  genel_mudur_yardimcisi: ['sayfa.matris'],
  mudur: ['sayfa.matris'],
  planlama_muduru: ['sayfa.matris'],
  planlama_proje: ['sayfa.matris'],
  uretim_muduru: ['sayfa.matris'],
};
