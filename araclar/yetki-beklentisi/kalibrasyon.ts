import type { RolParcasi } from './tur.ts';

// Ölçü aletleri (`kalibrasyon`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const KALIBRASYON: RolParcasi = {
  genel_mudur: ['sayfa.kalibrasyon'],
  genel_mudur_yardimcisi: ['sayfa.kalibrasyon'],
  kalite: ['kalibrasyon.yaz', 'sayfa.kalibrasyon'],
  mudur: ['sayfa.kalibrasyon'],
  uretim_muduru: ['sayfa.kalibrasyon'],
};
