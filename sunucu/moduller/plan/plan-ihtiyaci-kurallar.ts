import { tesisGunu } from '#paylasilan/zaman.ts';
import { esdegerStokPayi } from './esdeger-stok-kurallar.ts';
import { bizimArz, musteriPayiniDus, type MusteriArziGirdisi } from './musteri-arzi-kurallar.ts';
import { hazirLotDusumu, type AgacLotlari, type HazirLot, type UretimArzi } from './mrp-kurallar.ts';

// Plan malzeme ihtiyacı (898 a, Dal 2), saf. Canlıya alınan planın açık emirlerinden satın alınacak malzeme eksiği: emrin kalan sarfı
// (brüt ihtiyaç eksi verilmiş net sarf) malzemeyi tüketen adımların canlı başlangıcına göre sıralanır, serbest stok en erken tüketime
// düşer; karşılanamayan miktar malzeme başına toplanır. Açık sipariş ve açık talep satın almanın kendi tablosudur, orada düşülür.
// 1542 a (1472 M2): rotası olan yarı mamul ve mamul bileşen önce kendi serbest stoğuyla aynı sırada netlenir; karşılanamayan miktar
// ürün ağacıyla (agaclar) yaprağa açılır ve açılan satın alınan malzeme aynı tüketim anıyla ihtiyaca eklenir (MRP raporuyla aynı kural).

// Satın alınan katalog türleri (eksik-stok-kurallar HAM_TURLER ile aynı küme): yarı mamul ve mamul üretilir, ihtiyacı satın almaya gitmez.
export const SATIN_ALINAN_TURLER: ReadonlySet<string> = new Set(['hammadde', 'ticari_mal']);
const ESIK = 1e-9;
export const EN_COK_EMIR = 200;

export interface IhtiyacGirdisi {
  // Canlıya alınmış ve açık emirler.
  emirler: readonly { id: number; no: string }[];
  // Üretim emri -> adım malzemeleri (brüt, ondalık metin); ürünü olmayan emirde null.
  ihtiyaclar: ReadonlyMap<number, readonly { malzemeNo: number; opNo: number; brut: string }[] | null>;
  // Emre verilen: net sarf ve statü zincirindeki miktar (B-2482-8), malzeme başına ondalık metin; aynı malzemenin satırları toplanır.
  sarflar: readonly { emirId: number; malzemeId: number; miktar: string }[];
  // `${uretimEmriId}:${opNo}` -> adımın canlı plandaki başlangıcı (ms). Canlıda yeri olmayan adım yoktur.
  baslangiclar: ReadonlyMap<string, number>;
  kartlar: ReadonlyMap<number, { tur: string }>;
  // Stok kaydı olan kartın serbest miktarı; kaydı olmayan kart haritada yoktur (stoku bilinmiyor, sıfır sayılır).
  serbest: ReadonlyMap<number, string>;
  // Açılan ürün -> 1 adedi için yaprak malzeme miktarları; haritada olmayan ürün açılmaz.
  agaclar: ReadonlyMap<number, ReadonlyMap<number, number>>;
  // 3463-1b: kart -> eşdeğer grubu (kart dahil); grubun stoğu birlikte sayılır. Üyelerin serbest miktarı serbest'te olmalıdır.
  esdegerler?: ReadonlyMap<number, readonly number[]>;
  // 4498 D1: açık üretim emirlerinin kalan çıktısı (mrp-kurallar uretimArzlari); ürün stoktan sonra bununla netlenir.
  uretimArzlari?: ReadonlyMap<number, readonly UretimArzi[]>;
  // 5151: sahipsiz lotların ve artan parçanın BÜTÜN açık emirlere ataması (MRP'nin listesi); burada olmayan emre düşen lot yok sayılır,
  // canlıdaki emirden ikinci kez düşülmez.
  hazirLotlar?: readonly HazirLot[];
  // Ağaçta düşen sahipsiz lotlar (açılan ürün -> yaprak -> lotlar); miktar agaclar'da zaten düşüktür, burası yalnız hazirParca içindir.
  agacLotlari?: ReadonlyMap<number, AgacLotlari>;
  // 5459: serbest'in içinde müşterilerin lotlarında olan.
  musteriArzi?: MusteriArziGirdisi;
}

export interface PlanIhtiyaci {
  malzemeNo: number;
  // Stokla karşılanamayan miktar, kartın stok biriminde, dört haneye yuvarlanmış.
  miktar: number;
  // Stoğun karşılamadığı ilk tüketimin tesis günü.
  gerekenTarih: string;
  // Eksiği olan emirler, tüketim sırasıyla; en çok EN_COK_EMIR (satın almanın tablosu sınırı).
  emirler: string[];
  // 4216 A: eksiğin emir kırılımı, emirler ile aynı sırada ve sınırda; satın alma her emre ayrı kalem açar. Toplamı en çok miktardır
  // (sınırı aşan emirlerin payı kırılımda yoktur).
  dagilim: EmirPayi[];
  stokBilinmiyor: boolean;
  // 5151: ihtiyacı azaltan hazır (bitmiş işten kalan) parça adedi; yoksa alan yoktur. Lot, yer ve eski iş yazılmaz: satın alan stok görmeyebilir.
  hazirParca?: number;
}
export interface EmirPayi { emirId: number; emirNo: string; miktar: number; gerekenTarih: string }

interface Tuketim { emirId: number; emirNo: string; miktar: number; zaman: number }

const sayi = (m: string): number => { const n = Number(m); return Number.isFinite(n) ? n : 0; };
const yuvarla = (n: number): number => Math.round(n * 10_000) / 10_000;

// Emir başına kalan tüketimler (brüt eksi verilmiş sarf eksi hazır lotun payı); satın alınan malzeme ve ürün ayrı toplanır.
// hazir: malzemenin ihtiyacını azaltan, emre atanmış lotların adedi (lot malzemeyi birden çok adımda azaltsa da bir kez).
function tuketimleriTopla(g: Omit<IhtiyacGirdisi, 'agaclar'>): { tuketimler: Map<number, Tuketim[]>; urunler: Map<number, Tuketim[]>; hazir: Map<number, number> } {
  const hazir = new Map<number, number>();
  const tuketimler = new Map<number, Tuketim[]>();
  const urunler = new Map<number, Tuketim[]>();
  for (const e of g.emirler) {
    const satirlar = g.ihtiyaclar.get(e.id);
    if (!satirlar) continue;
    const malzeme = new Map<number, { brut: number; zaman: number }>();
    for (const s of satirlar) {
      const m = malzeme.get(s.malzemeNo) ?? { brut: 0, zaman: Infinity };
      m.brut += sayi(s.brut);
      m.zaman = Math.min(m.zaman, g.baslangiclar.get(`${e.id}:${s.opNo}`) ?? Infinity);
      malzeme.set(s.malzemeNo, m);
    }
    const lotlar = (g.hazirLotlar ?? []).filter((h) => h.emirId === e.id);
    const dusum = hazirLotDusumu(satirlar, lotlar);
    for (const [no, m] of malzeme) {
      // Tüketen adımlarından hiçbiri canlı planda değilse ihtiyaç plandan gelmez.
      if (!Number.isFinite(m.zaman)) continue;
      const verilen = g.sarflar.filter((x) => x.emirId === e.id && x.malzemeId === no).reduce((t, x) => t + sayi(x.miktar), 0);
      const kalan = m.brut - verilen - (dusum.get(no) ?? 0);
      if (m.brut - verilen > ESIK) for (const h of lotlar) if (hazirLotDusumu(satirlar, [h]).has(no)) hazir.set(no, (hazir.get(no) ?? 0) + h.dusulen);
      if (kalan <= ESIK) continue;
      const hedef = SATIN_ALINAN_TURLER.has(g.kartlar.get(no)?.tur ?? '') ? tuketimler : urunler;
      hedef.set(no, [...(hedef.get(no) ?? []), { emirId: e.id, emirNo: e.no, miktar: kalan, zaman: m.zaman }]);
    }
  }
  return { tuketimler, urunler, hazir };
}

const zamanla = (l: readonly Tuketim[]): Tuketim[] => [...l].sort((a, b) => a.zaman - b.zaman || a.emirNo.localeCompare(b.emirNo, 'tr'));
const musterisiz = (no: number, l: readonly Tuketim[], g: Pick<IhtiyacGirdisi, 'musteriArzi'>): Tuketim[] => musteriPayiniDus(no, zamanla(l), g.musteriArzi).filter((t) => t.miktar > ESIK);
const bizimSerbest = (g: Pick<IhtiyacGirdisi, 'serbest' | 'musteriArzi'>): ReadonlyMap<number, string> =>
  g.musteriArzi === undefined ? g.serbest : new Map([...g.serbest].map(([no, m]) => [no, String(bizimArz(no, sayi(m), g.musteriArzi))]));

// Serbest stok en erken tüketime düşer; sonra günü tüketim gününden sonra olmayan üretim arzı (4498 D1; tarihsiz arz düşmez, tüketimin günü
// hep bellidir), en son günü sorulmayan fason çıktısı (5221; MRP ile aynı kural). Karşılanamayan tüketimler sırasıyla döner.
function stoklaNetle(l: readonly Tuketim[], serbest: string | undefined, arzlar: readonly UretimArzi[] = []): Tuketim[] {
  let stok = serbest === undefined ? 0 : Math.max(0, sayi(serbest));
  const arz = arzlar.flatMap((x) => (x.tarih === null ? [] : [{ tarih: x.tarih, kalan: Math.max(0, x.miktar) }])).sort((a, b) => a.tarih.localeCompare(b.tarih));
  let fason = arzlar.reduce((t, x) => t + (x.fasondan === true ? Math.max(0, x.miktar) : 0), 0);
  const acik: Tuketim[] = [];
  for (const t of zamanla(l)) {
    const karsilanan = Math.min(stok, t.miktar);
    stok -= karsilanan;
    let kalan = t.miktar - karsilanan;
    const gun = tesisGunu(t.zaman);
    for (const x of arz) {
      if (kalan <= ESIK) break;
      if (x.tarih > gun) continue;
      const y = Math.min(x.kalan, kalan);
      x.kalan -= y;
      kalan -= y;
    }
    const f = Math.min(fason, kalan);
    fason -= f;
    kalan -= f;
    if (kalan > ESIK) acik.push({ ...t, miktar: kalan });
  }
  return acik;
}

// Açılacak ürünler ve stokla karşılanamayan toplamları: çağıran ağacı bu miktarla okur ve agaclar'ı ondan kurar.
export function acilacakUrunler(g: Omit<IhtiyacGirdisi, 'agaclar'>): Map<number, number> {
  const sonuc = new Map<number, number>();
  const serbest = bizimSerbest(g);
  for (const [no, l] of tuketimleriTopla(g).urunler) {
    const toplam = stoklaNetle(musterisiz(no, l, g), serbest.get(no), g.uretimArzlari?.get(no)).reduce((t, x) => t + x.miktar, 0);
    if (toplam > ESIK) sonuc.set(no, toplam);
  }
  return sonuc;
}

export function planIhtiyaclari(g: IhtiyacGirdisi): PlanIhtiyaci[] {
  const { tuketimler, urunler, hazir } = tuketimleriTopla(g);
  const serbest = bizimSerbest(g);
  for (const [no, l] of urunler) urunler.set(no, musterisiz(no, l, g));
  for (const l of g.agacLotlari?.values() ?? []) for (const [no, lotlar] of l.yaprak) for (const h of lotlar) hazir.set(no, (hazir.get(no) ?? 0) + h.dusulen);
  for (const [no, l] of urunler) {
    const agac = g.agaclar.get(no);
    if (agac === undefined) continue;
    for (const t of stoklaNetle(l, serbest.get(no), g.uretimArzlari?.get(no))) {
      for (const [alt, birim] of agac) {
        if (!SATIN_ALINAN_TURLER.has(g.kartlar.get(alt)?.tur ?? '') || !(t.miktar * birim > ESIK)) continue;
        tuketimler.set(alt, [...(tuketimler.get(alt) ?? []), { ...t, miktar: t.miktar * birim }]);
      }
    }
  }
  for (const [no, l] of tuketimler) tuketimler.set(no, musterisiz(no, l, g));
  const sonuc: PlanIhtiyaci[] = [];
  // Açılan ürün stoğunu kendi talebine kullanır: eşdeğer payında yalnız artanı verir, pay almaz (Risk 3463-1b K1).
  const toplam = new Map([...urunler].map(([no, l]) => [no, Math.min(Math.max(0, sayi(serbest.get(no) ?? '0')), l.reduce((t, x) => t + x.miktar, 0))]));
  for (const [no, l] of tuketimler) toplam.set(no, (toplam.get(no) ?? 0) + l.reduce((t, x) => t + x.miktar, 0));
  const pay = esdegerStokPayi(toplam, serbest, g.esdegerler ?? new Map());
  for (const [no, l] of tuketimler) {
    const kayit = serbest.get(no);
    const grupPayi = pay.get(no) ?? 0;
    let stok = Math.max(0, (kayit === undefined ? 0 : Math.max(0, sayi(kayit))) + grupPayi);
    let eksik = 0;
    let ilk: number | null = null;
    const emirler: string[] = [];
    const paylar = new Map<number, { emirNo: string; miktar: number; zaman: number }>();
    for (const t of l) {
      const karsilanan = Math.min(stok, t.miktar);
      stok -= karsilanan;
      const kalan = t.miktar - karsilanan;
      if (kalan <= ESIK) continue;
      eksik += kalan;
      ilk ??= t.zaman;
      if (emirler.length < EN_COK_EMIR && !emirler.includes(t.emirNo)) emirler.push(t.emirNo);
      const p = paylar.get(t.emirId);
      if (p) p.miktar += kalan;
      else if (paylar.size < EN_COK_EMIR) paylar.set(t.emirId, { emirNo: t.emirNo, miktar: kalan, zaman: t.zaman });
    }
    if (ilk === null || yuvarla(eksik) <= 0) continue;
    const dagilim = [...paylar].map(([emirId, p]) => ({ emirId, emirNo: p.emirNo, miktar: yuvarla(p.miktar), gerekenTarih: tesisGunu(p.zaman) }))
      .filter((p) => p.miktar > 0);
    sonuc.push({ malzemeNo: no, miktar: yuvarla(eksik), gerekenTarih: tesisGunu(ilk), emirler, dagilim, stokBilinmiyor: kayit === undefined && grupPayi <= ESIK, ...(hazir.has(no) ? { hazirParca: yuvarla(hazir.get(no)!) } : {}) });
  }
  return sonuc.sort((a, b) => a.gerekenTarih.localeCompare(b.gerekenTarih) || a.malzemeNo - b.malzemeNo);
}
