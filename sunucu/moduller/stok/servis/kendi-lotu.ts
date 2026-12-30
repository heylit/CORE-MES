// 5594: işin kendi kartındaki ham maddesi. Birlikte bölünmüş ve birleşmiş emirler tek iştir (4866).
import type { Db } from '#cekirdek/db.ts';
import { bolunmeAileleri, emirDurumlari, emirlerinKatildigi, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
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
export async function korunanHam(db: Db, malzemeId: number, haric: number | null = null): Promise<KorunanHam> {
  const lotlar = await sorgular.islerinHamLotlari(db, malzemeId);
  if (lotlar.length === 0) return { toplam: 0n, sahipli: new Map() };
  const { isi, uyeler } = await islerinAilesi(db, [...lotlar.map((l) => l.uretimEmriId), ...(haric === null ? [] : [haric])]);
  const durumlar = await emirDurumlari(db, uyeler);
  const acik = uyeler.filter((e) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(e) ?? ''));
  const firmada = await firmadakiHamlar(db, [malzemeId]);
  const ihtiyaclar = await hamIhtiyaclari(db, acik, malzemeId);
  const harici = haric === null ? null : isi(haric);
  let toplam = 0n;
  const sahipli = new Map<number, bigint>();
  for (const is of new Set(lotlar.map((l) => isi(l.uretimEmriId)))) {
    if (is === harici) continue;
    const topla = <T>(l: readonly T[], emri: (x: T) => number, m: (x: T) => bigint): bigint => l.reduce((t, x) => (isi(emri(x)) === is ? t + m(x) : t), 0n);
    let kalan = korunanMiktar({
      lotta: topla(lotlar, (l) => l.uretimEmriId, (l) => binde(l.miktar)),
      gereken: topla(ihtiyaclar, (x) => x.emirId, (x) => (x.istenen > 0n ? x.istenen : 0n)),
      ayrilan: topla(ihtiyaclar, (x) => x.emirId, (x) => x.ayrilan),
      firmada: topla(acik, (e) => e, (e) => firmada.isin(malzemeId, e)),
    });
    toplam += kalan;
    for (const l of lotlar) {
      if (l.sahip === null || isi(l.uretimEmriId) !== is) continue;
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

// Kapanmış işlerin depoda kalan ham madde lotları: kimse beklemediğinden açık bir işe sorusuz verilir; verilen kısım o işin yeni lotu olur.
// Bölündüğü işlerden biri sürüyorsa iş kapanmamıştır. Dönen: lotun kapanmış emri.
export interface KapaliIsinLotu { uretimEmriId: number }
interface LotSatiri { malzemeId: number; konumId: number; partiId: number | null }
const acikDurum = (durum: string | undefined): boolean => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durum ?? '');
export async function kapaliIslerinLotlari(db: Db, satirlar: readonly LotSatiri[]): Promise<(s: LotSatiri) => KapaliIsinLotu | null> {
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
    return k === undefined || k.malzemeId !== s.malzemeId || !depo.has(s.konumId) || suren.has(isi(k.uretimEmriId)) ? null : { uretimEmriId: k.uretimEmriId };
  };
}
export const acikIsMi = async (db: Db, uretimEmriId: number | null): Promise<boolean> => uretimEmriId !== null && acikDurum((await emirDurumlari(db, [uretimEmriId])).get(uretimEmriId));
// Verilecek satır, malzemeyi alan işle birlikte: iş açık, malzeme işlenmemiş ve sağlamsa kapanmış işin lotu; değilse null.
export async function kapaliIsinHamLotu(db: Db, v: LotSatiri & { uretimEmriId: number | null; statuId: number | null; kalite: KaliteDurumu }): Promise<KapaliIsinLotu | null> {
  if (v.partiId === null || v.statuId !== null || v.kalite !== 'serbest' || !await acikIsMi(db, v.uretimEmriId)) return null;
  return (await kapaliIslerinLotlari(db, [v]))(v);
}
