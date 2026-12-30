// 5594: işin kendi kartındaki ham maddesi. Birlikte bölünmüş ve birleşmiş emirler tek iştir (4866).
import type { Db } from '#cekirdek/db.ts';
import { bolunmeAileleri, emirDurumlari, emirMalzemeleri, emirlerinKatildigi, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { binde, depodaMi, korunanMiktar } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { kaliteLotuEngeli } from '../uretim-lotu-kurallar.ts';
import { firmadakiHamlar } from './firmadaki-ham.ts';
import { depoIstasyonlari } from './rafa.ts';
import { hamIhtiyaclari } from './verilen.ts';

interface Isler { isi: (emirId: number) => number; uyeler: number[] }
export async function islerinAilesi(db: Db, emirler: readonly number[]): Promise<Isler> {
  const katildigi = await emirlerinKatildigi(db, emirler);
  const asil = (e: number): number => katildigi.get(e)?.emirId ?? e;
  const aile = await bolunmeAileleri(db, [...new Set([...emirler, ...emirler.map(asil)])], true);
  const ustu = new Map(aile.map((x) => [x.id, x.ustId]));
  const isi = (emirId: number): number => {
    const gecen = new Set<number>();
    let e = asil(emirId);
    for (let u = ustu.get(e) ?? null; u !== null && !gecen.has(u); u = ustu.get(e) ?? null) { gecen.add(e); e = u; }
    return e;
  };
  return { isi, uyeler: [...new Set([...emirler.map(asil), ...aile.map((x) => x.id)])] };
}

// Açık işlerin serbest toplamda duran kendi lotlarından hâlâ gereken miktar; başka işe kendiliğinden ayrılmaz. haric: ayırmayı isteyen iş, kendi
// lotu ona engel değildir. İhtiyacında bu malzeme olmayan işin lotu (alt parça işinin ürettiği) korunmaz. sahipli: korunanın müşterilerin
// lotlarında duran kısmı; iş önce onu harcar, kalanı bizimkindendir (5459).
export interface KorunanHam { toplam: bigint; sahipli: ReadonlyMap<number, bigint> }
// korunan: işin lotlarından korunan; giden: aynı işlemde lotlarından başka işe verilen. ihtiyacta: iş bu malzemeyi istiyor mu.
interface LotHesabi { lotlar: Awaited<ReturnType<typeof sorgular.islerinHamLotlari>>; isi: (emirId: number) => number; korunan: (is: number, giden?: bigint) => bigint; ihtiyacta: (is: number) => boolean }
async function lotHesabi(db: Db, malzemeId: number, emirler: readonly number[]): Promise<LotHesabi | null> {
  const lotlar = await sorgular.islerinHamLotlari(db, malzemeId);
  if (lotlar.length === 0) return null;
  const { isi, uyeler } = await islerinAilesi(db, [...lotlar.map((l) => l.uretimEmriId), ...emirler]);
  const durumlar = await emirDurumlari(db, uyeler);
  const acik = uyeler.filter((e) => acikDurum(durumlar.get(e)));
  const firmada = await firmadakiHamlar(db, [malzemeId]);
  const ihtiyaclar = await hamIhtiyaclari(db, acik, malzemeId);
  const korunan = (is: number, giden = 0n): bigint => {
    const topla = <T>(l: readonly T[], emri: (x: T) => number, m: (x: T) => bigint): bigint => l.reduce((t, x) => (isi(emri(x)) === is ? t + m(x) : t), 0n);
    return korunanMiktar({
      lotta: topla(lotlar, (l) => l.uretimEmriId, (l) => binde(l.miktar)) - giden,
      gereken: topla(ihtiyaclar, (x) => x.emirId, (x) => (x.istenen > 0n ? x.istenen : 0n)),
      ayrilan: topla(ihtiyaclar, (x) => x.emirId, (x) => x.ayrilan),
      firmada: topla(acik, (e) => e, (e) => firmada.isin(malzemeId, e)),
    });
  };
  return { lotlar, isi, korunan, ihtiyacta: (is) => ihtiyaclar.some((x) => isi(x.emirId) === is) };
}
export async function korunanHam(db: Db, malzemeId: number, haric: number | null = null): Promise<KorunanHam> {
  const h = await lotHesabi(db, malzemeId, haric === null ? [] : [haric]);
  if (h === null) return { toplam: 0n, sahipli: new Map() };
  const harici = haric === null ? null : h.isi(haric);
  let toplam = 0n;
  const sahipli = new Map<number, bigint>();
  for (const is of new Set(h.lotlar.map((l) => h.isi(l.uretimEmriId)))) {
    if (is === harici) continue;
    let kalan = h.korunan(is);
    toplam += kalan;
    for (const l of h.lotlar) {
      if (l.sahip === null || h.isi(l.uretimEmriId) !== is) continue;
      const m = binde(l.miktar) < kalan ? binde(l.miktar) : kalan;
      sahipli.set(l.sahip, (sahipli.get(l.sahip) ?? 0n) + m);
      kalan -= m;
    }
  }
  return { toplam, sahipli };
}

// İşin kendi ham maddesi mi. Üretimden giren parçanın partisi de emir taşır; o, işin ham maddesi değildir.
export async function kendiHamLotuMu(db: Db, g: { malzemeId: number; partiId: number | null; uretimEmriId: number }): Promise<boolean> {
  const sahibi = g.partiId === null ? null : (await sorgular.partiBul(db, g.partiId))?.uretimEmriId ?? null;
  if (sahibi === null) return false;
  const { isi } = await islerinAilesi(db, [sahibi, g.uretimEmriId]);
  return isi(sahibi) === isi(g.uretimEmriId) && (await uretimEmriOzeti(db, sahibi))?.malzemeNo !== g.malzemeId;
}

// İşlerin depoda duran ham madde lotları. suren: iş ya da birlikte bölündüğü işlerden biri açık. aile: lotun işi ve birlikte bölündüğü işler;
// korunan miktar hepsinin ihtiyacından çıktığı için veriş onları birlikte kilitler.
export interface IsinDepoLotu { uretimEmriId: number; suren: boolean; aile: number[] }
interface LotSatiri { malzemeId: number; konumId: number; partiId: number | null }
const acikDurum = (durum: string | undefined): boolean => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durum ?? '');
async function depodakiIsLotlari(db: Db, satirlar: readonly LotSatiri[]): Promise<(s: LotSatiri) => IsinDepoLotu | null> {
  const kartlar = new Map((await sorgular.lotPartilerininKartlari(db, satirlar.flatMap((s) => (s.partiId === null ? [] : [s.partiId]))))
    .filter((k) => kaliteLotuEngeli(k.lotNo, k.kaliteKarari) === null).map((k) => [k.partiId, k]));
  if (kartlar.size === 0) return () => null;
  const { isi, uyeler } = await islerinAilesi(db, [...new Set([...kartlar.values()].map((k) => k.uretimEmriId))]);
  const durumlar = await emirDurumlari(db, uyeler);
  const suren = new Set(uyeler.filter((e) => acikDurum(durumlar.get(e))).map(isi));
  const yerler = await sorgular.teslimUclari(db, [...new Set(satirlar.map((s) => s.konumId))]);
  const depolar = yerler.some((y) => y.istasyonId !== null) ? await depoIstasyonlari(db) : [];
  const depo = new Set(yerler.filter((y) => depodaMi({ tur: y.tur, depoIstasyonu: y.istasyonId !== null && depolar.includes(y.istasyonId) })).map((y) => y.konumId));
  return (s) => {
    const k = s.partiId === null ? undefined : kartlar.get(s.partiId);
    return k === undefined || k.malzemeId !== s.malzemeId || !depo.has(s.konumId) ? null : { uretimEmriId: k.uretimEmriId, suren: suren.has(isi(k.uretimEmriId)), aile: uyeler.filter((e) => isi(e) === isi(k.uretimEmriId)) };
  };
}
// Kapanmış işlerinkiler: kimse beklemediğinden açık bir işe sorusuz verilir. Kişinin seçmediği yollar (öneri, liste) yalnız bunları görür.
export async function kapaliIslerinLotlari(db: Db, satirlar: readonly LotSatiri[]): Promise<(s: LotSatiri) => IsinDepoLotu | null> {
  const lotu = await depodakiIsLotlari(db, satirlar);
  return (s) => { const l = lotu(s); return l === null || l.suren ? null : l; };
}
export const acikIsMi = async (db: Db, uretimEmriId: number | null): Promise<boolean> => uretimEmriId !== null && acikDurum((await emirDurumlari(db, [uretimEmriId])).get(uretimEmriId));
// Verilecek satır, malzemeyi alan işle birlikte: iş açık, malzeme işlenmemiş ve sağlamsa başka işin lotu; verilen kısım alan işin yeni lotu olur.
// sorulur: komut kişiye başka işin malzemesini sorar (baska-is-payi.ts); süren işin lotu yalnız o zaman verilir.
export type Verilecek = LotSatiri & { uretimEmriId: number | null; statuId: number | null; kalite: KaliteDurumu; sorulur?: boolean };
export async function verilenIsLotu(db: Db, v: Verilecek): Promise<IsinDepoLotu | null> {
  if (v.partiId === null || v.uretimEmriId === null || v.statuId !== null || v.kalite !== 'serbest' || !await acikIsMi(db, v.uretimEmriId)) return null;
  const lot = (await depodakiIsLotlari(db, [v]))(v);
  if (lot === null || !lot.suren) return lot;
  if (v.sorulur !== true) return null;
  const { isi } = await islerinAilesi(db, [lot.uretimEmriId, v.uretimEmriId]);
  if (isi(lot.uretimEmriId) === isi(v.uretimEmriId)) return null;
  // Süren işin kendi ürettiği parça ona ayrılmış malzeme değildir; bugünkü yolundan gider.
  return (await emirMalzemeleri(db, [lot.uretimEmriId])).get(lot.uretimEmriId)?.malzemeNo === v.malzemeId ? null : lot;
}
// Süren işin, bu veriş yüzünden eksik kalacağı miktar. Fazlası verilen iş eksik kalmaz; ihtiyacında bu malzeme olmayan işe (muadil) ne kadar
// gerektiği bilinmediğinden verilenin tamamı söylenir. Şartlı lot teslimle verilmez ama sarfa çıkar.
export async function verilenLottanEksilen(db: Db, v: Verilecek & { miktar: bigint }): Promise<Map<number, bigint>> {
  const lot = await verilenIsLotu(db, { ...v, sorulur: true, kalite: v.kalite === 'sartli' ? 'serbest' : v.kalite });
  if (lot === null || !lot.suren) return new Map();
  const h = await lotHesabi(db, v.malzemeId, [lot.uretimEmriId]);
  if (h === null) return new Map();
  const is = h.isi(lot.uretimEmriId);
  if (!h.ihtiyacta(is)) return new Map([[lot.uretimEmriId, v.miktar]]);
  const kalan = h.korunan(is, v.miktar);
  return new Map([[lot.uretimEmriId, h.korunan(is) - (kalan > 0n ? kalan : 0n)]]);
}
