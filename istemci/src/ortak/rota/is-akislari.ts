import { menudeGorunur, maddeGorunurMu } from '#paylasilan/sayfalar.ts';
import type { SayfaTanimi } from '#paylasilan/sayfa-tanimi.ts';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { maddeyiBul, sayfasiniBul } from './hizli-isler.ts';

// Yan menünün "İş akışları" bölümü (3831 a): işin sırasıyla dizilmiş sayfalar. Yetki vermez: adım, sayfası (ve yolu bir ikinci
// menü maddesiyse o madde) kişiye açıksa görünür. Sayı yalnız adımın sayacı verilmişse ve sayfanın sayaç ucu varsa okunur;
// sayacı olmayan adımda rozet çizilmez (sıfır uydurulmaz).
export interface AkisAdimi {
  // Bir sayfanın kökü ya da ikinci menü maddesinin yolu.
  yol: `/${string}`;
  // Menüde kısa ad: 200 px menüde kesilmesin.
  ad: string;
  simge: SimgeAdi;
  // Sayfanın ikinci menü sayaç ucundaki anahtar; anlamı "bu adımda bekleyen iş" olan sayaç verilir.
  sayac?: string;
}

export interface IsAkisi {
  anahtar: string;
  ad: string;
  // Akış başlığının simgesi modül gruplarının simgesinden ayrıdır: daraltılmış menüde başlıklar karışmasın.
  simge: SimgeAdi;
  adimlar: readonly AkisAdimi[];
}

// Proje hedefindeki bağlanacak akışlar (A üretim, C tedarik, D finans) ve satış (3874): müşteriden faturaya.
export const IS_AKISLARI: readonly IsAkisi[] = [
  { anahtar: 'satis', ad: 'Satış', simge: 'target', adimlar: [
    { yol: '/musteri-tedarikci/musteriler', ad: 'Müşteri', simge: 'user' },
    { yol: '/siparisler/rfq', ad: 'RFQ', simge: 'mail' },
    { yol: '/siparisler/teklifler', ad: 'Teklif', simge: 'edit' },
    { yol: '/siparisler', ad: 'Sipariş', simge: 'list' },
    { yol: '/uretim-emirleri', ad: 'Üretim emri', simge: 'file' },
    { yol: '/sevkiyat', ad: 'Sevkiyat', simge: 'truck' },
    { yol: '/finans/kayitlar', ad: 'Fatura', simge: 'lira' },
  ] },
  { anahtar: 'uretim', ad: 'Üretim', simge: 'play', adimlar: [
    { yol: '/malzemeler', ad: 'Malzeme kartı', simge: 'tag' },
    { yol: '/recete-rota/schema', ad: 'Rota', simge: 'route' },
    { yol: '/uretim-emirleri', ad: 'Üretim emri', simge: 'file' },
    { yol: '/arkon', ad: 'İş emirleri', simge: 'gantt' },
    { yol: '/uretim-terminali', ad: 'Terminal', simge: 'laptop' },
    { yol: '/uretim-emirleri/kapanis', ad: 'Kapanış', simge: 'clipboard-check' },
  ] },
  { anahtar: 'tedarik', ad: 'Tedarik', simge: 'download', adimlar: [
    { yol: '/satin-alma/talepler', ad: 'Talep', simge: 'list', sayac: 'talepler' },
    { yol: '/satin-alma/onaylar', ad: 'Onay', simge: 'check', sayac: 'onaylar' },
    { yol: '/satin-alma/siparisler', ad: 'Sipariş', simge: 'cart' },
    { yol: '/stok/mal-kabul', ad: 'Mal kabul', simge: 'truck' },
    { yol: '/stok', ad: 'Stok', simge: 'pallet' },
  ] },
  { anahtar: 'finans', ad: 'Finans', simge: 'lira', adimlar: [
    { yol: '/musteri-tedarikci', ad: 'Firma', simge: 'users' },
    { yol: '/finans/kayitlar', ad: 'Kayıtlar', simge: 'file' },
    { yol: '/finans/nakit', ad: 'Nakit planı', simge: 'chart' },
    { yol: '/finans/gelir-tablosu', ad: 'Raporlar', simge: 'grid' },
  ] },
];

export interface GorunenAdim extends AkisAdimi {
  // Görünen adımlar içinde 1'den başlayan sıra.
  sira: number;
  // Adım sayısının okunacağı uç; yalnız sayacı olan adımda.
  sayacUcu?: `/${string}`;
  // Akışta bu yolun altında başka adım varsa bağlantı yalnız kendi yolunda seçili görünür ('/stok' ile '/stok/mal-kabul').
  tam: boolean;
}

export interface GorunenAkis {
  akis: IsAkisi;
  adimlar: readonly GorunenAdim[];
}

interface Gorunurluk {
  // Kişinin gördüğü sayfalar (kapalılar düşmüş).
  sayfalar: readonly Pick<SayfaTanimi, 'yol' | 'menudeGizli'>[];
  // Kapalı maddeleri düşmüş ikinci menüler.
  menuler: readonly { kok: string; sayacUcu?: `/${string}`; gruplar: readonly { maddeler: readonly { yol: string; islem: string; veya?: readonly string[] }[] }[] }[];
  islemler: readonly string[];
}

// Tek adım akış değildir: açık adımı ikiden az kalan akış düşer.
export function gorunenAkislar(akislar: readonly IsAkisi[], { sayfalar, menuler, islemler }: Gorunurluk): GorunenAkis[] {
  const menudekiler = sayfalar.filter((s) => menudeGorunur(s));
  return akislar.flatMap((akis) => {
    const acik = akis.adimlar.flatMap((adim) => {
      const sayfa = sayfasiniBul(menudekiler, adim.yol);
      if (sayfa === undefined) return [];
      if (adim.yol !== sayfa.yol) {
        const madde = maddeyiBul(menuler.filter((m) => m.kok === sayfa.yol), adim.yol);
        if (madde === undefined || !maddeGorunurMu(madde, islemler)) return [];
      }
      const ucu = adim.sayac === undefined ? undefined : menuler.find((m) => m.kok === sayfa.yol)?.sayacUcu;
      return [{ adim, ucu }];
    });
    if (acik.length < 2) return [];
    return [{
      akis,
      adimlar: acik.map(({ adim, ucu }, i) => ({
        ...adim,
        sira: i + 1,
        ...(ucu === undefined ? {} : { sayacUcu: ucu }),
        tam: acik.some((o) => o.adim.yol.startsWith(`${adim.yol}/`)),
      })),
    }];
  });
}
