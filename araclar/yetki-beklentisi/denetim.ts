import type { RolParcasi } from './tur.ts';

// Denetim kaydı (`denetim`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const DENETIM: RolParcasi = {
  genel_mudur: ['denetim.oku', 'sayfa.denetim'],
  genel_mudur_yardimcisi: ['denetim.oku', 'sayfa.denetim'],
  mudur: ['denetim.oku', 'sayfa.denetim'],
};
