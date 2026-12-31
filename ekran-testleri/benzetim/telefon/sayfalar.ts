import type { Hesap } from '../../hesaplar.ts';

export const BOYLAR = {
  'dik-360': { width: 360, height: 740 }, 'dik-390': { width: 390, height: 844 }, 'yan-740': { width: 740, height: 360 },
  'tablet-dik': { width: 768, height: 1024 }, 'tablet-yan': { width: 1024, height: 768 },
} as const;
export type Boy = keyof typeof BOYLAR;
export const HEPSI = Object.keys(BOYLAR) as Boy[];
const TABLET: readonly Boy[] = ['tablet-dik', 'tablet-yan'];

// Rolün gerçekten açtığı sayfalar. `bilgisayar`: düzenleme için geniş ekran isteyen sayfalar, telefon boyunda ölçülmez (4867 kart 1 a).
interface RolSayfalari { hesap: Hesap; telefon: readonly string[]; bilgisayar: readonly string[] }
export const SAYFALAR: readonly RolSayfalari[] = [
  { hesap: 'ornek.operator1', telefon: ['/', '/uretim-terminali', '/proje-gorevlerim', '/formlar', '/profil', '/bildirim-merkezi', '/ik-islemlerim', '/idari-isler'], bilgisayar: ['/arkon'] },
  { hesap: 'ornek.depo', telefon: ['/stok', '/stok/mal-kabul', '/stok/okut', '/stok/malzemeler', '/stok/depo', '/stok/uretim-lotlari', '/stok/uretim-emri-isleri', '/stok?pencere=istekler', '/stok?pencere=sayim', '/sevkiyat', '/takimhane', '/malzemeler'], bilgisayar: ['/etiket-merkezi', '/logo-irsaliyeleri'] },
  { hesap: 'ornek.mudur', telefon: ['/', '/onaylar', '/satin-alma/onaylar', '/uretim-emirleri', '/uretim-emirleri/hazirlik-listesi', '/oee', '/akis', '/istasyonlar', '/istasyonlar/personel', '/istasyonlar/yetkinlik', '/atolye', '/pano', '/finans', '/toplantilar'], bilgisayar: ['/plan', '/vardiya', '/istasyonlar?suzgec=makine', '/finans/firmalar', '/personel', '/nizamiye', '/denetim'] },
  { hesap: 'ornek.kalite', telefon: ['/', '/kalite-merkezi', '/kalite-merkezi/giris', '/kalite-merkezi/uygunsuzluklar', '/kalite-merkezi/cihazlar'], bilgisayar: ['/denetim-hazirlik', '/markalama', '/proses', '/cizimler'] },
  { hesap: 'ornek.satinalma', telefon: ['/satin-alma/talepler', '/satin-alma/siparisler', '/musteri-tedarikci'], bilgisayar: ['/satin-alma/teklifler'] },
  { hesap: 'ornek.satis', telefon: ['/siparisler', '/ortak-dosyalar'], bilgisayar: ['/siparisler/teklifler'] },
  { hesap: 'ornek.planlama', telefon: ['/projeler', '/takvim'], bilgisayar: ['/recete-rota', '/cnc-kurulum', '/geometri'] },
];

export const olculecekSayfalar = (boy: Boy, s: RolSayfalari): readonly string[] => (TABLET.includes(boy) ? [...s.telefon, ...s.bilgisayar] : s.telefon);
