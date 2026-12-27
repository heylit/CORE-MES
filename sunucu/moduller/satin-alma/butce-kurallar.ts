import type { AlimKalemi, ButceGiderKalemi } from '#paylasilan/sozlesme/finans.ts';
import type { SatirYolu } from './kurallar.ts';

// 4947: siparişin satırı hangi birimin hangi bütçe kalemine yazılır; fatura ve henüz faturalanmamış tutar aynı hedefi kullanır.
export interface ButceHedefi { birimNo: number | null; kalem: ButceGiderKalemi | null }

// Stoğa, emre, projeye ya da fasona giden alım üretim maliyetidir. Genel gider alımının kalemi talep kategorisine bir kez eşlenir;
// eşlenmemişse ve satırın yolu bilinmiyorsa kalem uydurulmaz.
export const satirKalemi = (yol: SatirYolu, kategoriKalemi: AlimKalemi | null): AlimKalemi | null =>
  (yol === 'bilinmiyor' ? null : yol === 'genel_gider' ? kategoriKalemi : 'uretim_maliyeti');

// Satırın masraflı değerinden siparişin bütün faturalarında eşlenmiş tutarı çıkınca kalan; belgenin para biriminde kuruş, kuru bilinmeyen
// siparişte boş.
export interface PaySatiri extends ButceHedefi { satirId: number; mal: number; kalan: number | null }
export interface FaturaPayi extends ButceHedefi { kurus: number }
export interface FaturaDagilimi {
  // 'kismi': bir bölümü eşlenmiş, artanı eşlenmemiş satırlara dağıtılmış. 'dagitilamadi': siparişin değeri yok ya da eşleme faturayı
  // aşıyor; faturanın tamamı belgenin kendi birimine ve kalemine kalır.
  kaynak: 'esleme' | 'kismi' | 'siparis' | 'dagitilamadi';
  paylar: FaturaPayi[];
  // Siparişi aşan tutar: belgede yazan birim ve kaleme gider.
  belgeyeKalan: number;
  satirPaylari: { satirId: number; kurus: number }[];
}
export function faturaDagilimi(belgeKurus: number, satirlar: readonly PaySatiri[], eslemeler: readonly { satirId: number; kurus: number }[]): FaturaDagilimi {
  const hedef = new Map(satirlar.map((r) => [r.satirId, r]));
  const sayilan = eslemeler.filter((e) => hedef.has(e.satirId));
  const eslenen = sayilan.reduce((t, e) => t + e.kurus, 0);
  const eslenmis = new Set(sayilan.map((e) => e.satirId)), bos = satirlar.filter((r) => r.mal > 0 && !eslenmis.has(r.satirId));
  if (sayilan.length === 0 ? bos.length === 0 : eslenen > belgeKurus) return { kaynak: 'dagitilamadi', paylar: [], belgeyeKalan: belgeKurus, satirPaylari: [] };
  // Eşlenmemiş artan, faturası bağlanmamış öteki satırların parasıdır; onlara kalanları kadar dağılır ki aynı tutar bağlananda da kalmasın.
  // Hiç eşlenmemiş faturada sınır yoktur: fiyat farkı da siparişin gideridir, kalan yoksa mal değeriyle bölünür.
  const artan = belgeKurus - eslenen;
  const dagitilan = sayilan.length === 0 ? artan : Math.min(artan, bos.reduce((t, r) => t + (r.kalan ?? Infinity), 0));
  const satirPaylari = [...sayilan.map(({ satirId, kurus }) => ({ satirId, kurus })), ...(dagitilan > 0 ? oranla(dagitilan, bos) : [])];
  const toplam = new Map<string, FaturaPayi>();
  for (const { satirId, kurus } of satirPaylari) {
    const { birimNo, kalem } = hedef.get(satirId)!;
    const a = `${String(birimNo)}/${String(kalem)}`;
    const p = toplam.get(a) ?? { birimNo, kalem, kurus: 0 };
    p.kurus += kurus;
    toplam.set(a, p);
  }
  return { kaynak: sayilan.length === 0 ? 'siparis' : dagitilan > 0 ? 'kismi' : 'esleme', paylar: [...toplam.values()].filter((p) => p.kurus !== 0), belgeyeKalan: artan - dagitilan, satirPaylari };
}
// Tutarı ağırlıklarıyla böler; hiç ağırlık yoksa eşit. Yuvarlama farkı son paya yazılır; paylar bölünen tutara kuruşuna eşittir.
export function payla(tutar: number, agirliklar: readonly number[]): number[] {
  const toplam = agirliklar.reduce((t, a) => t + a, 0);
  let verilen = 0;
  return agirliklar.map((a, i) => {
    const kurus = i === agirliklar.length - 1 ? tutar - verilen : Math.round(toplam > 0 ? (tutar * a) / toplam : tutar / agirliklar.length);
    verilen += kurus;
    return kurus;
  });
}
function oranla(tutar: number, hepsi: readonly PaySatiri[]): { satirId: number; kurus: number }[] {
  const kalanli = hepsi.some((r) => r.kalan === null) ? [] : hepsi.filter((r) => r.kalan! > 0);
  const [satirlar, agirlik] = kalanli.length > 0 ? [kalanli, (r: PaySatiri) => r.kalan!] : [hepsi, (r: PaySatiri) => r.mal];
  const paylar = payla(tutar, satirlar.map(agirlik));
  return satirlar.map((r, i) => ({ satirId: r.satirId, kurus: paylar[i]! }));
}

// Faturada miktar tutulmaz; faturalanmamış bölüm tutar ve teslimden çıkarılır. Tutarlar sipariş para biriminde, kuruş.
export interface BaglananGirdisi {
  // Kalanı kapatılmış siparişte teslim alınanın, ötekilerde satırın değeri.
  deger: number; faturalanan: number;
  // Daha teslim beklenmiyor: sipariş miktarı geldi ya da kalanı kapatıldı.
  teslimBitti: boolean; sonTeslim: string | null; sonFatura: string | null; bugun: string;
}
export const FATURASIZ_TESLIM_GUNU = 90;
export const SON_FATURA_YUZDESI = 90;
const gunFarki = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export interface Baglanan { kurus: number; durum: 'acik' | 'faturasi_baglanmamis'; faturasiEksik: boolean }
export function baglananTutar(g: BaglananGirdisi): Baglanan {
  const kalan = Math.max(0, g.deger - g.faturalanan);
  // Son teslimden sonra fatura kesilmişse iki durum vardır ve miktar bilinmediği için ayrılamaz: son fatura ucuz kesildi (artan borç
  // değildir) ya da bir parti daha faturalanacak (artan borçtur). Küçük fark ilki sayılır, büyüğü bağlananda kalır ve sayısı yazılır.
  const sonFaturaGeldi = g.teslimBitti && g.sonTeslim !== null && g.sonFatura !== null && g.sonFatura >= g.sonTeslim;
  const kurus = sonFaturaGeldi && g.faturalanan * 100 >= g.deger * SON_FATURA_YUZDESI ? 0 : kalan;
  const eski = kurus > 0 && g.teslimBitti && g.sonTeslim !== null && gunFarki(g.sonTeslim, g.bugun) > FATURASIZ_TESLIM_GUNU;
  return { kurus, durum: eski ? 'faturasi_baglanmamis' : 'acik', faturasiEksik: kurus > 0 && !eski && sonFaturaGeldi };
}

// Başkasına (ör. gümrükçü) ödenen masrafın faturası siparişe bağlanamaz, bağlanandan faturayla düşemez. Faturasının girilmesine son
// teslimden sonra bu kadar gün tanınır; sonra yalnız gerçek faturası sayılır. Süre tahmindir.
export const BASKASININ_FATURA_GUNU = 30;
export const baskasinaKalan = (g: { pay: number; teslimBitti: boolean; sonTeslim: string | null; bugun: string }): number =>
  (g.teslimBitti && (g.sonTeslim === null || gunFarki(g.sonTeslim, g.bugun) > BASKASININ_FATURA_GUNU) ? 0 : g.pay);

// 4947 madde 22, Soru 2 a: onaylı bütçeyi aşan alımı yalnız bütçe onay yetkisi olan onaylar. Kıyaslanan, alımın o birim ve kalemdeki
// artışıdır: tutarı düşen ya da aynı kalan alım, bütçe önceden aşılmış olsa da serbesttir.
export interface ButcePayi { yil: number; birimNo: number | null; kalem: AlimKalemi | null; kurus: number | null }
export interface AlimPayiSatiri extends ButcePayi { birimYazili: boolean; paraBirimi: string; deger: number }
export interface ButceSinirSatiri {
  yil: number; birimNo: number | null; birimYazili: boolean; kalem: AlimKalemi | null;
  // 'butcesiz': birimin o yıl hiç alım bütçesi yok, yalnız uyarır. 'hesaplanamadi': kuru bilinmeyen tutar.
  durum: 'sigiyor' | 'asiyor' | 'butcesiz' | 'hesaplanamadi';
  // Kalan, bu artıştan önceki.
  butce: number | null; kalan: number | null; artis: number | null; kursuz: number;
}
const anahtar = (x: { yil: number; birimNo: number | null; kalem: string | null }): string => `${x.yil}/${x.birimNo ?? ''}/${x.kalem ?? ''}`;
const kurusTopla = (l: readonly { kurus: number | null }[]): number => l.reduce((t, x) => t + (x.kurus ?? 0), 0);

export function artisSatirlari(once: readonly AlimPayiSatiri[], sonra: readonly AlimPayiSatiri[]): (ButcePayi & { birimYazili: boolean })[] {
  const gruplar = new Map<string, AlimPayiSatiri[]>();
  for (const x of sonra) gruplar.set(anahtar(x), [...gruplar.get(anahtar(x)) ?? [], x]);
  return [...gruplar].flatMap(([a, l]): (ButcePayi & { birimYazili: boolean })[] => {
    const eski = once.filter((x) => anahtar(x) === a), ilk = l[0]!, hedef = { yil: ilk.yil, birimNo: ilk.birimNo, kalem: ilk.kalem, birimYazili: l.every((x) => x.birimYazili) };
    if ([...eski, ...l].some((x) => x.kurus === null)) {
      const tutarlar = (s: readonly AlimPayiSatiri[]) => s.map((x) => `${x.paraBirimi}:${x.deger}`).sort().join('|');
      return tutarlar(eski) === tutarlar(l) ? [] : [{ ...hedef, kurus: null }];
    }
    const artis = kurusTopla(l) - kurusTopla(eski);
    return artis > 0 ? [{ ...hedef, kurus: artis }] : [];
  });
}

// Kullanım artışı da içerir (yazdıktan sonra okunur). Kalemi eşlenmemiş alım birimin bütün alım bütçesiyle kıyaslanır: eşlemesi
// kaldırılan kategori sınırı dolanmasın. Bütçesi olan birimin boş kalemi sıfır bütçedir, aynı nedenle. Birimi yazılmamış alım şirket
// geneli bütçesiyle kıyaslanır; o da boşsa onay ister, çünkü birimi boş bırakmak sınırı dolanırdı.
// Kalemi seçilmemiş kullanım önce birimin öteki kalemlerindeki boş yere sayılır, sığmayanı bu kalemin kalanından düşer: bütün kalemleri
// birden kapatmaz ama birimin toplamı da aşılamaz.
export function butceSiniri(artislar: readonly (ButcePayi & { birimYazili: boolean })[], hucreler: readonly ButcePayi[], kullanim: readonly ButcePayi[]): ButceSinirSatiri[] {
  return artislar.map(({ birimYazili, kurus, ...h }) => {
    const birimde = (x: ButcePayi): boolean => x.yil === h.yil && x.birimNo === h.birimNo;
    const butceler = hucreler.filter(birimde), kullanilanlar = kullanim.filter(birimde);
    const kalemin = (l: readonly ButcePayi[], kalem: AlimKalemi | null): number => kurusTopla(l.filter((x) => x.kalem === kalem));
    const kursuz = kullanilanlar.filter((x) => x.kurus === null && (h.kalem === null || x.kalem === h.kalem || x.kalem === null)).length;
    const otekiKalemler = new Set(butceler.flatMap((x) => (x.kalem === null || x.kalem === h.kalem ? [] : [x.kalem])));
    const otekilerdeBos = [...otekiKalemler].reduce((t, k) => t + Math.max(0, kalemin(butceler, k) - kalemin(kullanilanlar, k)), 0);
    const kullanilan = h.kalem === null ? kurusTopla(kullanilanlar) : kalemin(kullanilanlar, h.kalem) + Math.max(0, kalemin(kullanilanlar, null) - otekilerdeBos);
    const butce = butceler.length === 0 ? null : h.kalem === null ? kurusTopla(butceler) : kalemin(butceler, h.kalem);
    const kalan = butce === null ? null : butce - (kullanilan - (kurus ?? 0));
    const durum = butce === null && birimYazili ? 'butcesiz' : kurus === null ? 'hesaplanamadi' : kalan === null || kurus > kalan ? 'asiyor' : 'sigiyor';
    return { ...h, birimYazili, durum, butce, kalan, artis: kurus, kursuz };
  });
}
