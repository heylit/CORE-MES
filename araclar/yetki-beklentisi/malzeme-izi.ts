import type { RolParcasi } from './tur.ts';

// Malzeme 360 (`malzeme-izi`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const MALZEME_IZI: RolParcasi = {
  // 4927 MZ-1: beş rol yalnız okur; fiyat bölümü ayrıca finans.oku ister.
  depo: ['sayfa.malzeme-izi'],
  kalite: ['sayfa.malzeme-izi'],
  mudur: ['sayfa.malzeme-izi'],
  planlama_proje: ['sayfa.malzeme-izi'],
  satin_alma: ['sayfa.malzeme-izi'],
};
