import type { RolParcasi } from './tur.ts';

// Kuyruk (`kuyruk`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const KUYRUK: RolParcasi = {
  genel_mudur: ['sayfa.kuyruk'],
  genel_mudur_yardimcisi: ['sayfa.kuyruk'],
  mudur: ['sayfa.kuyruk'],
  operator: ['sayfa.kuyruk'],
  planlama_muduru: ['sayfa.kuyruk'],
  planlama_proje: ['sayfa.kuyruk'],
  uretim_muduru: ['sayfa.kuyruk'],
  vardiya_sorumlusu: ['sayfa.kuyruk'],
};
