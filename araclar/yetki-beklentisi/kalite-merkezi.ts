import type { RolParcasi } from './tur.ts';

// Kalite merkezi (`kalite-merkezi`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const KALITE_MERKEZI: RolParcasi = {
  genel_mudur: ['kalite-merkezi.oku', 'kalite-merkezi.onayla', 'sayfa.kalite-merkezi'],
  genel_mudur_yardimcisi: ['kalite-merkezi.oku', 'kalite-merkezi.onayla', 'sayfa.kalite-merkezi'],
  kalite: [
    'kalite-merkezi.oku', 'kalite-merkezi.onayla', 'kalite-merkezi.tedarikci-gor', 'kalite-merkezi.tedarikci-onayla', 'kalite-merkezi.yaz',
    'sayfa.kalite-merkezi',
  ],
  mudur: ['kalite-merkezi.oku', 'kalite-merkezi.onayla', 'sayfa.kalite-merkezi'],
  // 4513 madde 5: görme satın alma, Kalite ve planlama; form satın almada; yeniden açma yalnız yönetici bayrağında (satırsız).
  planlama_proje: ['kalite-merkezi.tedarikci-gor'],
  proses_muhendisi: ['kalite-merkezi.oku', 'sayfa.kalite-merkezi'],
  satin_alma: ['kalite-merkezi.tedarikci-degerlendir', 'kalite-merkezi.tedarikci-gor'],
  uretim_muduru: ['kalite-merkezi.oku', 'sayfa.kalite-merkezi'],
};
