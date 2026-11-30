import type { RolParcasi } from './tur.ts';

// Ana sayfa (`pano`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const PANO: RolParcasi = {
  genel_mudur: ['pano.sirket-ozeti'],
  genel_mudur_yardimcisi: ['pano.sirket-ozeti'],
  mudur: ['pano.sirket-ozeti'],
};
