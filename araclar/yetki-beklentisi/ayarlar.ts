import type { RolParcasi } from './tur.ts';

// Sistem Ayarları (`ayarlar`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const AYARLAR: RolParcasi = {
  satin_alma_muduru: ['sayfa.ayarlar'],
};
