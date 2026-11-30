import type { RolParcasi } from './tur.ts';

// Akış Süresi (`akis`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const AKIS: RolParcasi = {
  depo: ['akis.kart-oku'],
  genel_mudur: ['sayfa.akis'],
  genel_mudur_yardimcisi: ['sayfa.akis'],
  mudur: ['sayfa.akis'],
  planlama_muduru: ['sayfa.akis'],
  planlama_proje: ['sayfa.akis'],
  uretim_muduru: ['sayfa.akis'],
};
