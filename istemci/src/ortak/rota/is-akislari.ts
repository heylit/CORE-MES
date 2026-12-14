import { IKINCI_MENULER, SAYFALAR, menudeGorunur, maddeGorunurMu } from '#paylasilan/sayfalar.ts';
import type { IsAkisiTanimi } from '#paylasilan/sozlesme/ayarlar.ts';
import type { SayfaTanimi } from '#paylasilan/sayfa-tanimi.ts';
import { SIMGELER, type SimgeAdi } from '../tasarim/simgeler.ts';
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
    { yol: '/stok', ad: 'Mal kabul', simge: 'truck' },
    { yol: '/stok/malzemeler', ad: 'Stok', simge: 'pallet' },
  ] },
  { anahtar: 'finans', ad: 'Finans', simge: 'lira', adimlar: [
    { yol: '/musteri-tedarikci', ad: 'Firma', simge: 'users' },
    { yol: '/finans/kayitlar', ad: 'Kayıtlar', simge: 'file' },
    { yol: '/finans/nakit', ad: 'Nakit planı', simge: 'chart' },
    { yol: '/finans/gelir-tablosu', ad: 'Raporlar', simge: 'grid' },
  ] },
];

const simgeMi = (s: string): s is SimgeAdi => Object.hasOwn(SIMGELER, s);
// Adım sayacı tanımda tutulmaz (3874 a): yöneticinin eklediği adım, bilinen sayaçlı sayfaysa aynı sayıyı gösterir.
const SAYACLAR: ReadonlyMap<string, string> = new Map(IS_AKISLARI.flatMap((a) => a.adimlar.flatMap((d) => (d.sayac === undefined ? [] : [[d.yol, d.sayac] as const]))));

// Yöneticinin kaydettiği tanım (yoksa koddaki akışlar). Tanınmayan simge yedekle çizilir: eski istemci yeni simgede kırılmaz.
export function akislariKur(tanim: readonly IsAkisiTanimi[] | null | undefined): readonly IsAkisi[] {
  if (tanim === null || tanim === undefined) return IS_AKISLARI;
  return tanim.map((a) => ({
    anahtar: a.anahtar, ad: a.ad, simge: simgeMi(a.simge) ? a.simge : 'layers',
    adimlar: a.adimlar.map(adimKur),
  }));
}

export function adimKur(d: { yol: string; ad: string; simge: string }): AkisAdimi {
  const sayac = SAYACLAR.get(d.yol);
  return { yol: d.yol as `/${string}`, ad: d.ad, simge: simgeMi(d.simge) ? d.simge : 'file', ...(sayac === undefined ? {} : { sayac }) };
}

export const tanimaCevir = (akislar: readonly IsAkisi[]): IsAkisiTanimi[] =>
  akislar.map((a) => ({ anahtar: a.anahtar, ad: a.ad, simge: a.simge, adimlar: a.adimlar.map((d) => ({ yol: d.yol, ad: d.ad, simge: d.simge })) }));

export interface AdimAdayi {
  yol: `/${string}`;
  baslik: string;
  simge: SimgeAdi;
  // Seçicide yolun altında yazan yer (menü grubu ya da modül adı).
  yer: string;
}

// Akışa eklenebilecek sayfalar: menüde görünen sayfa kökleri ve ikinci menü maddeleri; sunucu aynı listeyle doğrular.
export function adimAdaylari(): AdimAdayi[] {
  const goruldu = new Set<string>();
  const ekle = (yol: string, baslik: string, simge: string, yer: string): AdimAdayi[] => {
    if (goruldu.has(yol) || !/^\/[a-z0-9/-]*$/.test(yol)) return [];
    goruldu.add(yol);
    return [{ yol: yol as `/${string}`, baslik, simge: simgeMi(simge) ? simge : 'file', yer }];
  };
  return [
    ...IKINCI_MENULER.flatMap((m) => m.gruplar.flatMap((g) => g.maddeler.flatMap((x) => ekle(x.yol, x.baslik, x.simge, m.baslik)))),
    ...SAYFALAR.filter((s) => menudeGorunur(s)).flatMap((s) => ekle(s.yol, s.baslik, s.simge, s.grup)),
  ];
}

export interface AdayGrubu {
  // Ana menüdeki sayfa (kökü seçilebilir); ikinci menüsü olmayan modülde altlar boştur.
  sayfa: AdimAdayi;
  // Sayfanın ikinci menü maddeleri (alt sayfalar), menüdeki sırayla.
  altlar: readonly AdimAdayi[];
}

// Seçicide sayfa ve alt sayfaları (4312): her ana menü sayfası kendi ikinci menü maddeleriyle bir grup. Arama sayfa ya da alt
// sayfa adında geçerse grup kalır; sayfa adı tutarsa bütün altları, yalnız alt tutarsa yalnız o altlar görünür. Sınır yoktur.
export function adayGruplari(arama = ''): AdayGrubu[] {
  const adaylar = adimAdaylari();
  const bul = (yol: string) => adaylar.find((x) => x.yol === yol);
  const a = arama.trim().toLocaleLowerCase('tr');
  const tutar = (x: AdimAdayi) => a === '' || x.baslik.toLocaleLowerCase('tr').includes(a);
  const gorunen = SAYFALAR.filter((s) => menudeGorunur(s));
  // Menüde gizli sayfanın ikinci menüsü (eski Rota ekranları) adımları aday olduğundan o da grup olur; başlığı sayfanın kendi
  // adıdır, çünkü ikinci menü başlığı menüdeki yeni sayfanınkiyle aynı olabilir ve iki grup ayırt edilemez.
  const kokler = [
    ...gorunen.map((s) => ({ yol: s.yol, baslik: s.baslik })),
    ...IKINCI_MENULER.filter((m) => !gorunen.some((s) => s.yol === m.kok))
      .map((m) => ({ yol: m.kok, baslik: SAYFALAR.find((s) => s.yol === m.kok)?.baslik ?? m.baslik })),
  ];
  return kokler.flatMap((s) => {
    const aday = bul(s.yol);
    if (aday === undefined) return [];
    // Kökün ikinci menüdeki adı (Sevkiyat > "Sevk planı") sayfa adından ayrıysa yanında yazar; ikisiyle de bulunur.
    const sayfa: AdimAdayi = { ...aday, baslik: s.baslik, yer: aday.baslik === s.baslik ? '' : aday.baslik };
    const altlar = (IKINCI_MENULER.find((m) => m.kok === s.yol)?.gruplar ?? [])
      .flatMap((g) => g.maddeler.flatMap((x) => (x.yol === s.yol ? [] : [bul(x.yol)].filter((y): y is AdimAdayi => y !== undefined))));
    if (tutar(sayfa) || (sayfa.yer !== '' && sayfa.yer.toLocaleLowerCase('tr').includes(a))) return [{ sayfa, altlar }];
    const tutanlar = altlar.filter(tutar);
    return tutanlar.length === 0 ? [] : [{ sayfa, altlar: tutanlar }];
  });
}

export interface GorunenAdim extends AkisAdimi {
  // Görünen adımlar içinde 1'den başlayan sıra.
  sira: number;
  // Adım sayısının okunacağı uç; yalnız sayacı olan adımda.
  sayacUcu?: `/${string}`;
  // Akışta bu yolun altında başka adım varsa bağlantı yalnız kendi yolunda seçili görünür ('/stok' ile '/stok/malzemeler').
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
