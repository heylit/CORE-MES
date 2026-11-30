import type { RolParcasi } from './tur.ts';

// Üretim Hazırlık (`arkon`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const ARKON: RolParcasi = {
  bakim: ['arkon.bakim', 'sayfa.arkon'],
  cam: ['arkon.hazirlik', 'arkon.kuyruk-ata', 'arkon.kuyruk-sirala', 'sayfa.arkon'],
  depo: ['arkon.operator', 'sayfa.uretim-terminali'],
  genel_mudur: ['arkon.amir', 'arkon.yansima-oku', 'arkon.yansima-yeniden', 'sayfa.arkon', 'sayfa.uretim-terminali'],
  genel_mudur_yardimcisi: ['arkon.amir', 'arkon.yansima-oku', 'arkon.yansima-yeniden', 'sayfa.arkon', 'sayfa.uretim-terminali'],
  kalite: ['arkon.kalite', 'sayfa.arkon', 'sayfa.uretim-terminali'],
  mudur: ['arkon.amir', 'arkon.yansima-oku', 'arkon.yansima-yeniden', 'sayfa.arkon', 'sayfa.uretim-terminali'],
  operator: ['arkon.operator', 'sayfa.uretim-terminali'],
  planlama_muduru: ['arkon.kuyruk-ata', 'arkon.kuyruk-sirala', 'arkon.planlama', 'arkon.yansima-oku', 'arkon.yansima-yeniden', 'sayfa.arkon'],
  planlama_proje: ['arkon.kuyruk-ata', 'arkon.kuyruk-sirala', 'arkon.planlama', 'arkon.yansima-oku', 'arkon.yansima-yeniden', 'sayfa.arkon'],
  sevkiyat: ['sayfa.uretim-terminali'],
  uretim_muduru: ['arkon.amir', 'arkon.yansima-oku', 'arkon.yansima-yeniden', 'sayfa.arkon', 'sayfa.uretim-terminali'],
  vardiya_sorumlusu: ['arkon.amir', 'sayfa.arkon', 'sayfa.uretim-terminali'],
};
