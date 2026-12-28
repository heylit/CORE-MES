import type { Komut } from '../../ortak/rota/komutlar.ts';

// Ctrl K komutları (1237, 1230 a): yazma ve yetki açılan ekranın ucundadır. Talep yalnız Talepler sayfasının formundan açılır (2405 a, 4414).
export const komutlar: readonly Komut[] = [
  {
    anahtar: 'satin-alma-talep-ac', sira: 20, baslik: 'Malzeme talep et', aciklama: 'Talepler sayfasında yeni talep formunu açar.',
    sozcukler: ['talep aç', 'taleplerim', 'ihtiyaç', 'satın alma'], simge: 'edit', yol: '/satin-alma/talepler?bolum=yeni', islem: 'satin-alma.talep-ac', kisa: 'Talep aç',
  },
  {
    anahtar: 'satin-alma-onay-bekleyenler', sira: 30, baslik: 'Onay bekleyen talepler', aciklama: 'Onayınızı bekleyen satın alma taleplerini açar.',
    sozcukler: ['onayla', 'satın alma'], simge: 'check', yol: '/satin-alma/onaylar', islem: 'satin-alma.onayla', kisa: 'Talep onayı', sayac: { kaynak: 'satin-alma-onay-is', kalem: 'onay' },
  },
  {
    anahtar: 'satin-alma-siparis-ver', sira: 40, baslik: 'Onaylı talebe sipariş ver', aciklama: 'Talepler listesini açar; sipariş talebin kendi satırından verilir.',
    sozcukler: ['satın alma siparişi'], simge: 'cart', yol: '/satin-alma/talepler', islem: 'satin-alma.yaz', kisa: 'Sipariş ver', sayac: { kaynak: 'satin-alma-is', kalem: 'siparis' },
  },
  {
    anahtar: 'satin-alma-geciken-teslim', sira: 50, baslik: 'Teslimi geciken siparişler', aciklama: 'Satın alma siparişlerini geciken süzgeciyle açar.',
    sozcukler: ['geciken teslim', 'tedarikçi'], simge: 'clock', yol: '/satin-alma/siparisler?durum=geciken', islem: 'satin-alma.oku', kisa: 'Geciken teslim', sayac: { kaynak: 'satin-alma-is', kalem: 'geciken-teslim' },
  },
  {
    anahtar: 'satin-alma-teklifler', sira: 60, baslik: 'Tedarikçi teklifleri', aciklama: 'Satın alma tekliflerini açar.',
    sozcukler: ['satın alma teklifi'], simge: 'tag', yol: '/satin-alma/teklifler', islem: 'satin-alma.oku', kisa: 'Teklifler',
  },
  {
    anahtar: 'satin-alma-fason', sira: 70, baslik: 'Fason işler', aciklama: 'Dış operasyonları açar.',
    sozcukler: ['dış operasyon', 'fasoncu'], simge: 'rotate', yol: '/satin-alma/dis-operasyonlar', islem: 'satin-alma.oku', kisa: 'Fason işler',
  },
];
