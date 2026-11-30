import type { RolParcasi } from './tur.ts';

// Müşteriler ve tedarikçiler (`musteri-tedarikci`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const MUSTERI_TEDARIKCI: RolParcasi = {
  depo: ['musteri-tedarikci.oku', 'sayfa.musteri-tedarikci'],
  genel_mudur: ['musteri-tedarikci.oku', 'sayfa.musteri-tedarikci'],
  genel_mudur_yardimcisi: ['musteri-tedarikci.oku', 'sayfa.musteri-tedarikci'],
  kalite: ['musteri-tedarikci.oku', 'sayfa.musteri-tedarikci'],
  mudur: ['musteri-tedarikci.oku', 'sayfa.musteri-tedarikci'],
  muhasebe_finans: ['musteri-tedarikci.oku', 'musteri-tedarikci.yaz', 'sayfa.musteri-tedarikci'],
  planlama_muduru: ['musteri-tedarikci.oku', 'musteri-tedarikci.yaz', 'sayfa.musteri-tedarikci'],
  planlama_proje: ['musteri-tedarikci.oku', 'musteri-tedarikci.yaz', 'sayfa.musteri-tedarikci'],
  satin_alma: ['musteri-tedarikci.oku', 'musteri-tedarikci.yaz', 'sayfa.musteri-tedarikci'],
  satin_alma_muduru: ['musteri-tedarikci.oku', 'musteri-tedarikci.yaz', 'sayfa.musteri-tedarikci'],
  satis: ['musteri-tedarikci.oku', 'musteri-tedarikci.yaz', 'sayfa.musteri-tedarikci'],
  sevkiyat: ['musteri-tedarikci.oku'],
};
