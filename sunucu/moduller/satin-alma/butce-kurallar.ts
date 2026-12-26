import type { ButceGiderKalemi } from '#paylasilan/sozlesme/finans.ts';
import type { SatirYolu } from './kurallar.ts';

// 4947: siparişin satırı hangi birimin hangi bütçe kalemine yazılır; fatura ve henüz faturalanmamış tutar aynı hedefi kullanır.
export interface ButceHedefi { birimNo: number | null; kalem: ButceGiderKalemi | null }

// Stoğa, emre, projeye ya da fasona giden alım üretim maliyetidir. Genel gider alımının kalemi talep kategorisine bir kez eşlenir;
// eşlenmemişse ve satırın yolu bilinmiyorsa kalem uydurulmaz.
export const satirKalemi = (yol: SatirYolu, kategoriKalemi: ButceGiderKalemi | null): ButceGiderKalemi | null =>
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
// Yuvarlama farkı son satıra yazılır; paylar bölünen tutara kuruşuna eşittir.
function oranla(tutar: number, hepsi: readonly PaySatiri[]): { satirId: number; kurus: number }[] {
  const kalanli = hepsi.some((r) => r.kalan === null) ? [] : hepsi.filter((r) => r.kalan! > 0);
  const [satirlar, agirlik] = kalanli.length > 0 ? [kalanli, (r: PaySatiri) => r.kalan!] : [hepsi, (r: PaySatiri) => r.mal];
  const toplam = satirlar.reduce((t, r) => t + agirlik(r), 0);
  let verilen = 0;
  return satirlar.map((r, i) => {
    const kurus = i === satirlar.length - 1 ? tutar - verilen : Math.round((tutar * agirlik(r)) / toplam);
    verilen += kurus;
    return { satirId: r.satirId, kurus };
  });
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
