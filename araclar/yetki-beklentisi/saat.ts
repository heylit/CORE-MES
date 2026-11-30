import type { RolParcasi } from './tur.ts';

// Akıllı saat (`saat`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const SAAT: RolParcasi = {
  bakim: ['saat.oku', 'saat.uyari-ustlen'],
  genel_mudur: ['saat.uyari-ustlen'],
  genel_mudur_yardimcisi: ['saat.uyari-ustlen'],
  kalite: ['saat.uyari-ustlen'],
  mudur: ['saat.uyari-ustlen'],
  planlama_muduru: ['saat.uyari-ustlen'],
  planlama_proje: ['saat.uyari-ustlen'],
  uretim_muduru: ['saat.oku', 'saat.uyari-ustlen'],
  vardiya_sorumlusu: ['saat.oku', 'saat.uyari-ustlen'],
};
