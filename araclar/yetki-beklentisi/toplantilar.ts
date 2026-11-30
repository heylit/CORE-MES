import type { RolParcasi } from './tur.ts';

// Toplantılar (`toplantilar`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const TOPLANTILAR: RolParcasi = {
  genel_mudur: ['sayfa.toplantilar', 'toplantilar.yaz', 'toplantilar.oku'],
  genel_mudur_yardimcisi: ['sayfa.toplantilar', 'toplantilar.yaz', 'toplantilar.oku'],
  mudur: ['sayfa.toplantilar', 'toplantilar.yaz', 'toplantilar.oku'],
  planlama_muduru: ['sayfa.toplantilar', 'toplantilar.yaz'],
  planlama_proje: ['sayfa.toplantilar', 'toplantilar.yaz'],
  satin_alma_muduru: ['sayfa.toplantilar', 'toplantilar.yaz'],
  uretim_muduru: ['sayfa.toplantilar', 'toplantilar.yaz'],
};
