import type { RolParcasi } from './tur.ts';

// Denetim hazırlığı (`denetim-hazirlik`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const DENETIM_HAZIRLIK: RolParcasi = {
  // 4881: yıllık denetim planını yalnız Genel Müdür onaylar.
  genel_mudur: ['denetim-hazirlik.oku', 'denetim-hazirlik.plan-onayla', 'denetim-hazirlik.yaz', 'sayfa.denetim-hazirlik'],
  genel_mudur_yardimcisi: ['denetim-hazirlik.oku', 'denetim-hazirlik.yaz', 'sayfa.denetim-hazirlik'],
  kalite: ['denetim-hazirlik.oku', 'denetim-hazirlik.yaz', 'sayfa.denetim-hazirlik'],
  mudur: ['denetim-hazirlik.oku', 'denetim-hazirlik.yaz', 'sayfa.denetim-hazirlik'],
  planlama_muduru: ['denetim-hazirlik.oku', 'sayfa.denetim-hazirlik'],
  planlama_proje: ['denetim-hazirlik.oku', 'sayfa.denetim-hazirlik'],
};
