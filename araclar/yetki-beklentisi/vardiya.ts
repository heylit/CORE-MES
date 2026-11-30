import type { RolParcasi } from './tur.ts';

// Vardiya ve mesai (`vardiya`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const VARDIYA: RolParcasi = {
  genel_mudur: ['sayfa.vardiya', 'vardiya.durus-yaz', 'vardiya.gecmis-yaz', 'vardiya.tanim-yaz', 'vardiya.yaz'],
  genel_mudur_yardimcisi: ['sayfa.vardiya', 'vardiya.durus-yaz', 'vardiya.gecmis-yaz', 'vardiya.tanim-yaz', 'vardiya.yaz'],
  idari_isler: ['sayfa.vardiya'],
  insan_kaynaklari: ['sayfa.vardiya', 'vardiya.tanim-yaz'],
  mudur: ['sayfa.vardiya', 'vardiya.durus-yaz', 'vardiya.gecmis-yaz', 'vardiya.tanim-yaz', 'vardiya.yaz'],
  planlama_muduru: ['sayfa.vardiya', 'vardiya.durus-yaz', 'vardiya.tanim-yaz', 'vardiya.yaz'],
  planlama_proje: ['sayfa.vardiya', 'vardiya.durus-yaz', 'vardiya.tanim-yaz', 'vardiya.yaz'],
  uretim_muduru: ['sayfa.vardiya', 'vardiya.durus-yaz', 'vardiya.gecmis-yaz', 'vardiya.tanim-yaz', 'vardiya.yaz'],
  vardiya_sorumlusu: ['sayfa.vardiya', 'vardiya.tanim-yaz', 'vardiya.yaz'],
};
