import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type AdimGecisi, hesapKokleri } from '../../uretim-emirleri/disari.ts';
import { hesaplariyla, type Koku, type PayOkumasi, uyelereBol } from '../aile-payi-kurallar.ts';
import { ayniLot, type LotYeri } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';

// 5386: işin stoktaki payı, hesabı birlikte yürüyen kollarınkiyle okunur. is: kararı verilen ya da sayan. kok: payının okunduğu iş. uyeler: hareketi
// onun payı sayılanlar, kendisi önde.
export interface PaySahibi {
  readonly is: number; readonly kok: number; readonly uyeler: readonly [number, ...number[]];
  readonly koku: (isler: readonly (number | null)[]) => Promise<Koku>;
}

// Karar ve azaltma: satırdaki bütün işler hesaplarının köküne çevrilir. Bir iş bir kez sorulur.
export async function hesabinPayi(db: Db, is: number, gecis: AdimGecisi | null): Promise<PaySahibi> {
  const uyeler = gecis?.emirler() ?? [], koku = kokBulucu(db, new Map(uyeler.map((e) => [e, gecis!.kok])));
  return { is, kok: (await koku([is]))(is), uyeler: [is, ...uyeler.filter((e) => e !== is)], koku };
}
export const kokBulucu = (db: Db, bilinen = new Map<number, number>()): PaySahibi['koku'] => async (isler) => {
  const yeni = [...new Set(isler)].filter((e): e is number => e !== null && !bilinen.has(e)), kokler = yeni.length === 0 ? null : await hesapKokleri(db, yeni);
  for (const e of yeni) bilinen.set(e, kokler!.get(e) ?? e);
  return (e) => bilinen.get(e) ?? e;
};
// Sayım: sayan ve ona katılmış kollar; yan yana süren partiler ayrıdır.
export function sayaninPayi(gecis: AdimGecisi, is: number): PaySahibi {
  const uyeler = gecis.birlikteSuren(is);
  return { is, kok: is, uyeler: [is, ...uyeler.filter((e) => e !== is)], koku: () => Promise.resolve((e) => (uyeler.includes(e) ? is : e)) };
}
// Fasondan dönüp giriş kontrolünü bekleyen parça ilk parça kararının payı değildir: durduğu satırda başka işinki gibi okunur.
export function girisiAyri(sahip: PaySahibi, donusler: readonly (LotYeri & { uretimEmriId: number })[]): PaySahibi {
  if (donusler.length === 0) return sahip;
  return { ...sahip, koku: async (isler) => { const koku = await sahip.koku(isler); return (is, yer) => (yer !== undefined && donusler.some((d) => d.uretimEmriId === is && ayniLot(d, yer)) ? -is : koku(is)); } };
}
// Ayrılıp bu işe dönmüş kolların adına duran da işin payıdır.
export const kollariyla = (sahip: PaySahibi, kollar: readonly number[]): PaySahibi => (kollar.length === 0 ? sahip : {
  ...sahip, uyeler: [...sahip.uyeler, ...kollar], koku: async (isler) => { const koku = await sahip.koku(isler); return (is, yer) => (is !== null && kollar.includes(is) ? sahip.kok : koku(is, yer)); },
});
export const tekIsinPayi = (is: number): PaySahibi => ({ is, kok: is, uyeler: [is], koku: () => Promise.resolve((e) => e) });
// Çevrilecek parça önce işin kendi adına duranda, sonra hesabını paylaşanlarınkinde aranır: kararı verilmemiş kolun parçası yerinde kalır.
export const kendisiOnce = (sahip: PaySahibi): PaySahibi[] => (sahip.uyeler.length === 1 ? [sahip] : [tekIsinPayi(sahip.is), sahip]);

export const hesaplariylaOku = async <S>(sahip: PaySahibi, o: PayOkumasi<S>): Promise<PayOkumasi<S>> => hesaplariyla(o, await sahip.koku([...o.netler, ...o.tasimalar].map((x) => x.uretimEmriId)));
// Yoldaki teslimin sahibi de köke çevrilir.
export async function teslimleriyle<T extends { sahibi: number | null }>(sahip: PaySahibi, teslimler: readonly T[]): Promise<T[]> {
  const koku = await sahip.koku(teslimler.map((t) => t.sahibi));
  return teslimler.map((t) => (t.sahibi === null ? t : { ...t, sahibi: koku(t.sahibi) }));
}
// Yerde çevrilecek miktar, hareketi yazılacak işlere bölünür.
export async function isleriyle(
  db: Db, sahip: PaySahibi, yer: LotYeri & { malzemeId: number; statuId: number | null; kalite: KaliteDurumu }, miktar: bigint,
): Promise<{ uretimEmriId: number; miktar: bigint }[]> {
  if (sahip.uyeler.length === 1) return [{ uretimEmriId: sahip.is, miktar }];
  const koku = await sahip.koku(sahip.uyeler);
  return uyelereBol((await sorgular.kaliteNetleri(db, yer.malzemeId, yer.statuId, yer.kalite)).filter((n) => ayniLot(n, yer) && koku(n.uretimEmriId, n) === sahip.kok), sahip.uyeler, miktar);
}
