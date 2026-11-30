import type { RolParcasi } from './tur.ts';

// SmartES (`smartes`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const SMARTES: RolParcasi = {
  genel_mudur: ['sayfa.smartes'],
  genel_mudur_yardimcisi: ['sayfa.smartes'],
  mudur: ['sayfa.smartes', 'smartes.adet-onayla'],
  planlama_muduru: ['sayfa.smartes'],
  planlama_proje: ['sayfa.smartes', 'smartes.adet-onayla'],
  uretim_muduru: ['sayfa.smartes'],
};
