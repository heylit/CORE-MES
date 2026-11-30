import type { RolParcasi } from './tur.ts';

// Duruş ve hurda nedenleri (`durus-nedenleri`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const DURUS_NEDENLERI: RolParcasi = {
  genel_mudur: ['sayfa.durus-nedenleri'],
  genel_mudur_yardimcisi: ['sayfa.durus-nedenleri'],
  mudur: ['durus-nedenleri.yaz', 'sayfa.durus-nedenleri'],
  planlama_muduru: ['sayfa.durus-nedenleri'],
  planlama_proje: ['durus-nedenleri.yaz', 'sayfa.durus-nedenleri'],
  uretim_muduru: ['sayfa.durus-nedenleri'],
};
