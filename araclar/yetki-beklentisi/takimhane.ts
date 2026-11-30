import type { RolParcasi } from './tur.ts';

// Takımhane (`takimhane`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const TAKIMHANE: RolParcasi = {
  bakim: ['sayfa.takimhane'],
  depo: ['sayfa.takimhane', 'takimhane.cikis-iade'],
  genel_mudur: ['sayfa.takimhane', 'takimhane.cikis-iade'],
  genel_mudur_yardimcisi: ['sayfa.takimhane', 'takimhane.cikis-iade'],
  mudur: ['sayfa.takimhane', 'takimhane.cikis-iade'],
  takimhane_operatoru: ['sayfa.takimhane', 'takimhane.cikis-iade'],
  uretim_muduru: ['sayfa.takimhane'],
};
