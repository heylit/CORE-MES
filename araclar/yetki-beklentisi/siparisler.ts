import type { RolParcasi } from './tur.ts';

// Satış siparişleri (`siparisler`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
// 3829: satış RFQ (Soru Merkezi A, 29.11).
export const SIPARISLER: RolParcasi = {
  cam: ['siparisler.rfq-degerlendir', 'sayfa.siparisler'],
  depo: ['sayfa.siparisler', 'siparisler.oku'],
  genel_mudur: [
    'sayfa.siparisler', 'siparisler.fiyat-oku', 'siparisler.iskonto-onayla', 'siparisler.maliyet-oku', 'siparisler.oku', 'siparisler.onayla',
    'siparisler.termin-dene', 'siparisler.termin-onayla', 'siparisler.yaz', 'siparisler.rfq-yaz', 'siparisler.rfq-degerlendir',
    'siparisler.rfq-karar',
  ],
  genel_mudur_yardimcisi: [
    'sayfa.siparisler', 'siparisler.fiyat-oku', 'siparisler.iskonto-onayla', 'siparisler.maliyet-oku', 'siparisler.oku', 'siparisler.onayla',
    'siparisler.termin-dene', 'siparisler.termin-onayla', 'siparisler.yaz', 'siparisler.rfq-yaz', 'siparisler.rfq-degerlendir',
    'siparisler.rfq-karar',
  ],
  kalite: ['sayfa.siparisler', 'siparisler.oku', 'siparisler.rfq-degerlendir'],
  mudur: [
    'sayfa.siparisler', 'siparisler.fiyat-oku', 'siparisler.iskonto-onayla', 'siparisler.maliyet-oku', 'siparisler.oku', 'siparisler.onayla',
    'siparisler.termin-dene', 'siparisler.termin-onayla', 'siparisler.yaz', 'siparisler.rfq-yaz', 'siparisler.rfq-degerlendir',
    'siparisler.rfq-karar',
  ],
  muhasebe_finans: ['sayfa.siparisler', 'siparisler.fiyat-oku', 'siparisler.oku', 'siparisler.yaz'],
  planlama_muduru: ['sayfa.siparisler', 'siparisler.oku', 'siparisler.termin-dene', 'siparisler.termin-onayla', 'siparisler.yaz'],
  planlama_proje: [
    'sayfa.siparisler', 'siparisler.oku', 'siparisler.termin-onayla', 'siparisler.yaz', 'siparisler.rfq-yaz', 'siparisler.rfq-degerlendir',
  ],
  satis: [
    'sayfa.siparisler', 'siparisler.fiyat-oku', 'siparisler.oku', 'siparisler.termin-dene', 'siparisler.termin-onayla', 'siparisler.yaz',
    'siparisler.rfq-yaz',
  ],
  sevkiyat: ['sayfa.siparisler', 'siparisler.oku'],
};
