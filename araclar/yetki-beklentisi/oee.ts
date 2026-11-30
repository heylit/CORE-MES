import type { RolParcasi } from './tur.ts';

// OEE (`oee`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const OEE: RolParcasi = {
  genel_mudur: ['oee.oku', 'sayfa.oee'],
  genel_mudur_yardimcisi: ['oee.oku', 'sayfa.oee'],
  mudur: ['oee.oku', 'sayfa.oee'],
  planlama_muduru: ['oee.oku', 'sayfa.oee'],
  planlama_proje: ['oee.oku', 'sayfa.oee'],
  uretim_muduru: ['oee.oku', 'sayfa.oee'],
};
