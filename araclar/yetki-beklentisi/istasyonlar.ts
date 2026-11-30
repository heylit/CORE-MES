import type { RolParcasi } from './tur.ts';

// İstasyonlar (`istasyonlar`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
// 3165 a: istasyonlar.yaz sekiz eyleme bölündü; eski işlem ayrı kartla kalkana dek satırda kalır.
export const ISTASYONLAR: RolParcasi = {
  bakim: ['istasyonlar.makine-durumu', 'sayfa.istasyonlar'],
  cam: ['sayfa.istasyonlar'],
  genel_mudur: [
    'istasyonlar.makine-durumu', 'istasyonlar.yaz', 'istasyonlar.istasyon-yaz', 'istasyonlar.makine-yaz', 'istasyonlar.is-merkezi-yaz',
    'istasyonlar.kisi-ata', 'istasyonlar.ekip-yaz', 'istasyonlar.yetkinlik-yaz', 'istasyonlar.aparat-yaz', 'istasyonlar.tanim-yaz',
    'sayfa.istasyonlar',
  ],
  genel_mudur_yardimcisi: [
    'istasyonlar.makine-durumu', 'istasyonlar.yaz', 'istasyonlar.istasyon-yaz', 'istasyonlar.makine-yaz', 'istasyonlar.is-merkezi-yaz',
    'istasyonlar.kisi-ata', 'istasyonlar.ekip-yaz', 'istasyonlar.yetkinlik-yaz', 'istasyonlar.aparat-yaz', 'istasyonlar.tanim-yaz',
    'sayfa.istasyonlar',
  ],
  mudur: [
    'istasyonlar.makine-durumu', 'istasyonlar.yaz', 'istasyonlar.istasyon-yaz', 'istasyonlar.makine-yaz', 'istasyonlar.is-merkezi-yaz',
    'istasyonlar.kisi-ata', 'istasyonlar.ekip-yaz', 'istasyonlar.yetkinlik-yaz', 'istasyonlar.aparat-yaz', 'istasyonlar.tanim-yaz',
    'sayfa.istasyonlar',
  ],
  planlama_muduru: ['sayfa.istasyonlar'],
  planlama_proje: ['sayfa.istasyonlar'],
  uretim_muduru: [
    'istasyonlar.makine-durumu', 'istasyonlar.yaz', 'istasyonlar.istasyon-yaz', 'istasyonlar.makine-yaz', 'istasyonlar.is-merkezi-yaz',
    'istasyonlar.kisi-ata', 'istasyonlar.ekip-yaz', 'istasyonlar.yetkinlik-yaz', 'istasyonlar.aparat-yaz', 'istasyonlar.tanim-yaz',
    'sayfa.istasyonlar',
  ],
  vardiya_sorumlusu: ['istasyonlar.makine-durumu', 'sayfa.istasyonlar'],
};
