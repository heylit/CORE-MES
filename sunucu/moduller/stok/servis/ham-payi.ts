import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { bolunmeAileleri, emirDurumlari, emirlerinBirlesmisKollari, emirlerinMalzemeIhtiyaci } from '../../uretim-emirleri/disari.ts';
import { binde, type HamOlayi, type HamPay, type HamSatir, type PayDuzeltmesi, aileNetleri, hamPaylari, ihtiyacToplami, payindanGidenler } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { depoIstasyonlari } from './rafa.ts';

// 4866 (kullanıcı 23.12): bir emir için istasyona getirilen hammaddeyi başka emir harcayamaz. Hammadde rezerve edilmediği için kimin olduğu
// emrin hareketlerinden bilinir. Birlikte bölünmüş emirler (vardiya ve hatalı parça kolları) tek iştir: birbirinin hammaddesini harcar.
// İhtiyacından fazlası ve kapanmış işten artan ortaktır.
interface HamYeri { malzemeId: number; konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu }
export interface HamBolmesi { kendi: bigint; ortak: bigint }
// Karar bekleyen ve red satır bölünmez: kullanılabilir malzeme değildir, bugünkü gibi yalnız uyarıyla düşer.
// null: satır bölünmez (başka işin payı yok ya da istasyon satırı değil).
export type HamPaylariOkuyucu = (yer: HamYeri, emirler: readonly number[]) => HamBolmesi | null;
const yeri = (x: HamYeri): string => [x.malzemeId, x.konumId, x.partiId].join(':');
const anahtar = (x: HamYeri): string => `${yeri(x)}:${x.kaliteDurumu}`;
function satirlara<T extends HamYeri>(l: readonly T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of l) {
    const satir = m.get(anahtar(x));
    if (satir) satir.push(x);
    else m.set(anahtar(x), [x]);
  }
  return m;
}
export const hamKullanilir = (k: KaliteDurumu): boolean => k === 'serbest' || k === 'sartli';

// 5279: henüz yazılmamış gönderim. emir null ise işsizdir.
export interface HamGidisi extends HamYeri { miktar: bigint; emir: number | null; hedefKonumId: number }
// 5283: satırlardan gidenlerin paylarda yaptığı düzeltme. gidecekler (5279), kayıttakilerden sonra gitmiş sayılır.
async function gidenDuzeltmeleri(
  db: Db, yerler: readonly HamYeri[], isi: (emir: number) => number,
): Promise<(y: HamYeri, kalanIhtiyac: ReadonlyMap<number, bigint | null>, gidecekler?: readonly HamGidisi[]) => PayDuzeltmesi[]> {
  if (yerler.length === 0) return () => [];
  const depolar = new Set((await sorgular.istasyonKonumlari(db, await depoIstasyonlari(db))).map((x) => x.konumId));
  const olaylar = new Map<string, HamOlayi[]>();
  for (const x of await sorgular.istasyonHamOlaylari(db, [...new Map(yerler.map((y) => [yeri(y), y])).values()])) {
    const l = olaylar.get(yeri(x)) ?? [];
    olaylar.set(yeri(x), l);
    l.push({
      is: x.uretimEmriId === null ? null : isi(x.uretimEmriId), kalite: x.kaliteDurumu, miktar: binde(x.miktar), tur: x.tur, sarf: x.sarf,
      oteki: x.oteki === null || depolar.has(x.oteki) ? null : x.oteki,
    });
  }
  const hesaplanan = new Map<string, PayDuzeltmesi[]>();
  const hesapla = (y: HamYeri, kalanIhtiyac: ReadonlyMap<number, bigint | null>, ek: readonly HamOlayi[]): PayDuzeltmesi[] =>
    payindanGidenler([...olaylar.get(yeri(y)) ?? [], ...ek], kalanIhtiyac, depolar.has(y.konumId));
  return (y, kalanIhtiyac, gidecekler = []) => {
    const buradan = gidecekler.filter((g) => yeri(g) === yeri(y));
    if (buradan.length > 0) {
      return hesapla(y, kalanIhtiyac, buradan.map((g) => ({
        is: g.emir === null ? null : isi(g.emir), kalite: g.kaliteDurumu, miktar: -g.miktar, tur: 'giden', sarf: false, oteki: depolar.has(g.hedefKonumId) ? null : g.hedefKonumId,
      })));
    }
    const l = hesaplanan.get(yeri(y)) ?? hesapla(y, kalanIhtiyac, []);
    hesaplanan.set(yeri(y), l);
    return l;
  };
}
// Malzemelerin açık işleri ve daha ne kadarına ihtiyaçları olduğu. isi: emrin işi (birlikte bölünmüşlerin en üstü). ihtiyaclar'da
// olmayan iş kapanmıştır.
async function isleriOku(db: Db, malzemeler: readonly number[], emirler: readonly number[]) {
  const uyeler = await bolunmeAileleri(db, emirler, true);
  const ustu = new Map(uyeler.map((x) => [x.id, x.ustId]));
  const ustleri = (emir: number): number[] => {
    const l: number[] = [];
    for (let u = ustu.get(emir) ?? null; u !== null && u !== emir && !l.includes(u); u = ustu.get(u) ?? null) l.push(u);
    return l;
  };
  const isi = (emir: number): number => ustleri(emir).at(-1) ?? emir;
  const hepsi = [...new Set([...emirler, ...uyeler.map((x) => x.id)])];
  const durumlar = await emirDurumlari(db, hepsi);
  const aciklar = hepsi.filter((e) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(e) ?? ''));
  const receteler = await emirlerinMalzemeIhtiyaci(db, aciklar);
  // Ana emre katılmış kolun adedi ana emrin ihtiyacındadır; harcadığı da ondan düşer.
  const katilan = await emirlerinBirlesmisKollari(db, aciklar);
  const tuketim = new Map((await sorgular.emirlerinHamTuketimi(db, malzemeler, [...new Set([...aciklar, ...[...katilan.values()].flat()])])).map((x) => [`${String(x.malzemeId)}:${String(x.uretimEmriId)}`, binde(x.miktar)]));
  const ihtiyaclar = new Map(malzemeler.map((malzemeId) => {
    // İhtiyacı okunamayan (reçetesiz, muadil malzeme) işte sınır yoktur: getirilen kadarı korunur.
    const m = new Map<number, bigint | null>();
    for (const e of aciklar) {
      const brut = ihtiyacToplami((receteler.get(e) ?? []).map((x) => ({ malzemeId: x.malzemeNo, brut: x.brut }))).get(malzemeId);
      const onceki = m.get(isi(e));
      const harcanan = [e, ...(katilan.get(e) ?? []).filter((k) => !aciklar.includes(k))].reduce((t, k) => t + (tuketim.get(`${String(malzemeId)}:${String(k)}`) ?? 0n), 0n);
      m.set(isi(e), brut === undefined ? onceki ?? null : (onceki ?? 0n) + brut - harcanan);
    }
    for (const [is, x] of m) if (x !== null && x < 0n) m.set(is, 0n);
    return [malzemeId, m];
  }));
  return { isi, ustleri, aciklar, acikIsler: new Set(aciklar.map(isi)), ihtiyaclar };
}
// 5283: kapanan emirlerin istasyondaki hammadde neti, satırdaki paylarla aynı kuralla: başkasının adıyla ya da işi yazılmadan giden, kolun
// götürdüğü düşülür, ortaktan götürüp sonra getirdiği yine işin olur. Kapanış kapanan emrin kalanını da sorar, onun neti de kendisinindir.
export async function hamNetleriniDuzelt<T extends HamYeri & { uretimEmriId: number; statuId: number | null; net: bigint; bakiye: bigint }>(db: Db, satirlar: readonly T[]): Promise<T[]> {
  const hamlar = satirlar.filter((x) => x.statuId === null && x.bakiye > 0n);
  if (hamlar.length === 0) return [...satirlar];
  const malzemeler = [...new Set(hamlar.map((x) => x.malzemeId))];
  const netler = await sorgular.istasyonHamNetleri(db, malzemeler);
  const { isi, ustleri, ihtiyaclar } = await isleriOku(db, malzemeler, [...new Set([...netler, ...hamlar].map((x) => x.uretimEmriId))]);
  const duzeltmesi = await gidenDuzeltmeleri(db, hamlar, isi);
  const satirinNetleri = satirlara(netler);
  return satirlar.map((x) => {
    if (!hamlar.includes(x)) return x;
    const is = isi(x.uretimEmriId);
    const ailesi = new Map([[x.uretimEmriId, 0n], ...(satirinNetleri.get(anahtar(x)) ?? []).filter((n) => isi(n.uretimEmriId) === is).map((n): [number, bigint] => [n.uretimEmriId, binde(n.net)])]);
    const duzeltme = duzeltmesi(x, ihtiyaclar.get(x.malzemeId)!).reduce((t, g) => (g.is === is && g.kalite === x.kaliteDurumu ? t + g.miktar : t), 0n);
    return { ...x, net: x.net - ailesi.get(x.uretimEmriId)! + aileNetleri(ailesi, duzeltme, ustleri).get(x.uretimEmriId)! };
  });
}
// Sorgu sayısı malzeme, emir ve satır sayısından bağımsızdır; başka emrin hammaddesi yoksa tek okumadır. bol, satırları işlere böler; gidecekler
// verilirse o gönderimler yazılmış gibi. null: bölünecek satır yok.
async function hamBolmesiniOku(db: Db, istenen: readonly { malzemeId: number; emirler: readonly number[] }[], tekIs: boolean) {
  const malzemeler = [...new Set(istenen.map((x) => x.malzemeId))];
  const netler = malzemeler.length === 0 ? [] : (await sorgular.istasyonHamNetleri(db, malzemeler));
  const bolunen = malzemeler.filter((m) => netler.some((n) => n.malzemeId === m && (binde(n.net) > 0n || n.giden) && istenen.some((x) => x.malzemeId === m && (tekIs || !x.emirler.includes(n.uretimEmriId)))));
  if (bolunen.length === 0) return null;
  const duran = await sorgular.istasyonHamSatirlari(db, bolunen);
  // Neti olup bakiyesi kalmamış satır da listededir: kalitesi değişen parçanın neti partinin öteki kalitesine geçer.
  const bosalan = new Map(netler.filter((n) => bolunen.includes(n.malzemeId)).map((n) => [anahtar(n), { ...n, partiEmriId: null, serbest: '0' }]));
  for (const x of duran) bosalan.delete(anahtar(x));
  const satirlar = [...duran, ...bosalan.values()];
  const emirler = [...new Set([...netler.map((n) => n.uretimEmriId), ...satirlar.flatMap((x) => (x.partiEmriId === null ? [] : [x.partiEmriId])), ...istenen.flatMap((x) => x.emirler)])];
  const { isi, aciklar, acikIsler, ihtiyaclar } = await isleriOku(db, bolunen, emirler);
  // Giden hammaddenin payı gidenle gider (5283): yalnız işlerin malzeme getirdiği, bölünen satırların hareketi okunur.
  const payliYerler = new Set(netler.filter((n) => binde(n.net) > 0n || n.giden).map(yeri));
  const duzeltmesi = await gidenDuzeltmeleri(db, satirlar.filter((s) => s.partiEmriId === null && payliYerler.has(yeri(s))), isi);
  const satirinNetleri = satirlara(netler);
  const bol = (gidecekler: readonly HamGidisi[] = []): Map<string, HamPay> => new Map(bolunen.flatMap((malzemeId) => {
    const ihtiyac = ihtiyaclar.get(malzemeId)!;
    const l = satirlar.filter((x) => x.malzemeId === malzemeId).map((x): HamSatir => {
      const m = new Map<number, bigint>();
      const buradan = gidecekler.filter((y) => anahtar(y) === anahtar(x));
      for (const n of satirinNetleri.get(anahtar(x)) ?? []) m.set(isi(n.uretimEmriId), (m.get(isi(n.uretimEmriId)) ?? 0n) + binde(n.net));
      for (const y of buradan) if (y.emir !== null) m.set(isi(y.emir), (m.get(isi(y.emir)) ?? 0n) - y.miktar);
      for (const d of duzeltmesi(x, ihtiyac, gidecekler)) if (d.kalite === x.kaliteDurumu) m.set(d.is, (m.get(d.is) ?? 0n) + d.miktar);
      return {
        anahtar: anahtar(x), yer: yeri(x), kullanilir: hamKullanilir(x.kaliteDurumu), miktar: buradan.reduce((t, y) => t - y.miktar, binde(x.serbest)),
        sahibi: x.partiEmriId === null ? null : isi(x.partiEmriId), netler: new Map([...m].filter(([is]) => acikIsler.has(is))),
      };
    });
    return [...hamPaylari(l, ihtiyac)];
  }));
  return { bolunen, satirlar, isi, aciklar, bol };
}
// 5279: bu gönderim yazılırsa öteki açık işler kaynak istasyondaki paylarından ne kaybeder (iş: birlikte bölünmüşlerin en üstü). Başka istasyondaki
// pay kaybı karşılamaz: malzeme o işin yanında değildir. Aynı istasyondaki öteki lot karşılıyorsa iş eksik kalmaz.
export async function hamPayiKaybi(db: Db, g: HamGidisi): Promise<Map<number, bigint>> {
  const b = await hamBolmesiniOku(db, [{ malzemeId: g.malzemeId, emirler: g.emir === null ? [] : [g.emir] }], false);
  if (b === null) return new Map();
  const buradakiler = new Set(b.satirlar.filter((x) => x.konumId === g.konumId && hamKullanilir(x.kaliteDurumu)).map(anahtar));
  const paylari = (bolme: ReadonlyMap<string, HamPay>): Map<number, bigint> => {
    const m = new Map<number, bigint>();
    for (const [a, p] of bolme) if (buradakiler.has(a)) for (const [is, miktar] of p.paylar) m.set(is, (m.get(is) ?? 0n) + miktar);
    return m;
  };
  const kendisi = g.emir === null ? null : b.isi(g.emir);
  const sonra = paylari(b.bol([g]));
  return new Map([...paylari(b.bol())].map(([is, m]): [number, bigint] => [is, m - (sonra.get(is) ?? 0n)]).filter(([is, m]) => is !== kendisi && m > 0n));
}
// tekIs (5059): satırda başka işin payı yokken de işin kendi payı ortaktan ayrılır ve birlikte bölünmüş öteki emre açıkça ayrılmış hammadde bu
// payın dışında tutulur.
export async function hamPaylariniOku(db: Db, istenen: readonly { malzemeId: number; emirler: readonly number[] }[], g: { tekIs?: boolean } = {}): Promise<HamPaylariOkuyucu> {
  const b = await hamBolmesiniOku(db, istenen, g.tekIs === true);
  if (b === null) return () => null;
  const { bolunen, satirlar, isi, aciklar } = b;
  const bolme = b.bol();
  const ayrilanlar = g.tekIs === true ? (await sorgular.rezerveler(db, bolunen)).filter((r) => r.statuId === null && aciklar.includes(r.uretimEmriId)) : [];
  return (yer, istek) => {
    const pay = bolme.get(anahtar(yer));
    if (pay === undefined) return null;
    const isler = new Set(istek.map(isi));
    const kendisi = (p: HamPay): bigint => [...p.paylar].reduce((t, [is, m]) => (isler.has(is) ? t + m : t), 0n);
    // Ayrılan bir kez düşülür: işin öteki satırları karşıladıysa bu satırdan eksilmez.
    const otekine = ayrilanlar.filter((r) => r.malzemeId === yer.malzemeId && isler.has(isi(r.uretimEmriId)) && !istek.includes(r.uretimEmriId)).reduce((t, r) => t + binde(r.miktar), 0n);
    const oncekiler = otekine === 0n ? [] : satirlar.slice(satirlar.findIndex((x) => anahtar(x) === anahtar(yer)) + 1).filter((x) => x.malzemeId === yer.malzemeId);
    const kalan = oncekiler.reduce((t, x) => t - kendisi(bolme.get(anahtar(x))!), otekine);
    const kendi = kendisi(pay);
    const disi = kalan <= 0n ? 0n : kalan < kendi ? kalan : kendi;
    return { kendi: kendi - disi, ortak: pay.ortak + disi };
  };
}
