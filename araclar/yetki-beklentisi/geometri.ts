import type { RolParcasi } from './tur.ts';

// 3D Atölyesi (`geometri`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const GEOMETRI: RolParcasi = {
  cam: ['geometri.hesapla', 'geometri.oku', 'geometri.yuzey-yaz', 'sayfa.geometri'],
  kalite: ['geometri.hesapla', 'geometri.oku', 'sayfa.geometri'],
  mudur: ['geometri.oku', 'sayfa.geometri'],
  planlama_muduru: ['geometri.oku', 'sayfa.geometri'],
  planlama_proje: ['geometri.oku', 'sayfa.geometri'],
  proses_muhendisi: ['geometri.hesapla', 'geometri.kalibrasyon', 'geometri.oku', 'sayfa.geometri'],
};
