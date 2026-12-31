import type { Db } from '#cekirdek/db.ts';
import { besleyenIsler } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirAilesi } from './kol-emri.ts';

// 5551: girdi adayı okumalarının tek yeri. İşi besleyen alt işin serbest ürünü de adaydır; başka işin partisi değildir.
type Besleyen = Awaited<ReturnType<typeof besleyenIsler>>[number];
const urunuOlanlar = (l: readonly Besleyen[], emirler: readonly number[], malzemeId: number): number[] =>
  [...new Set(l.filter((x) => x.malzemeId === malzemeId && emirler.includes(x.emirId)).map((x) => x.id))];

export async function uretimGirdiKaynaklari(
  db: Db, malzemeId: number, statuId: number | null, istasyonKonumId: number, uretimEmriId: number | null, digerIstasyonlar = false, tumKalite = false, kollar: readonly number[] = [],
): ReturnType<typeof sorgular.uretimGirdiKaynaklari> {
  const emirler = uretimEmriId === null ? [] : [uretimEmriId, ...kollar];
  const satirlar = await reddedilensiz(db, malzemeId, statuId, await sorgular.uretimGirdiKaynaklari(db, malzemeId, statuId, istasyonKonumId, uretimEmriId, digerIstasyonlar, tumKalite, kollar, urunuOlanlar(await besleyenIsler(db, emirler), emirler, malzemeId)));
  return uretimEmriId === null || statuId === null ? satirlar : ustununLotundakiler(db, satirlar, { malzemeId, statuId, konumId: istasyonKonumId, uretimEmriId, kollar, tumKalite });
}
type Kaynak = Awaited<ReturnType<typeof sorgular.uretimGirdiKaynaklari>>[number];
// 5772: bölünen işin parçası üst işin lotunda kalmış olabilir. Kol onu saydıysa parça o istasyonda kolundur, saydığı kadar; lotu üstün diye görülmezse sonraki
// operasyon eksiden sayar ve kırmızı parça serbest ilerler. Kolun kendi lotu üstünkünden öncedir.
async function ustununLotundakiler(
  db: Db, satirlar: Kaynak[], g: { malzemeId: number; statuId: number; konumId: number; uretimEmriId: number; kollar: readonly number[]; tumKalite: boolean },
): Promise<Kaynak[]> {
  const ustler = (await emirAilesi(db, [g.uretimEmriId])).ustleri(g.uretimEmriId);
  if (ustler.length === 0) return satirlar;
  const kendi = [g.uretimEmriId, ...g.kollar].filter((e) => !ustler.includes(e));
  const anahtar = (x: { partiId: number | null; kaliteDurumu: string }): string => `${String(x.partiId)}|${x.kaliteDurumu}`;
  const netler = new Map((await sorgular.emrinKonumdakiNeti(db, kendi, [], g.konumId, g.malzemeId, g.statuId)).map((n) => [anahtar(n), binde(n.miktar)]));
  const gorulen = new Set(satirlar.flatMap((x) => (x.konumId === g.konumId ? [anahtar(x)] : [])));
  const ustunSatirlari = await sorgular.kartPartiKaynaklari(db, g.malzemeId, g.statuId, g.konumId, [...netler.keys()].flatMap((a) => (a.startsWith('null|') ? [] : [Number(a.split('|')[0])])));
  const eklenen = (await reddedilensiz(db, g.malzemeId, g.statuId, ustunSatirlari))
    .flatMap((x): Kaynak[] => {
      const net = netler.get(anahtar(x)), duran = binde(x.serbest);
      if (net === undefined || duran <= 0n || gorulen.has(anahtar(x)) || x.partiEmriId === null || !ustler.includes(x.partiEmriId) || (!g.tumKalite && x.kaliteDurumu !== 'serbest')) return [];
      return [{ ...x, serbest: bindenMetin(net < duran ? net : duran) }];
    });
  const ustun = (x: Kaynak): boolean => x.konumId === g.konumId && x.partiEmriId !== null && ustler.includes(x.partiEmriId);
  return [...satirlar.filter((x) => !ustun(x)), ...eklenen, ...satirlar.filter(ustun)];
}
// 5717: hatalı ayrılıp reddedilen parça hiçbir işin sayımının ve hurdasının girdisi olmaz; aynı satırda uygunsuzluktan kırmızı duran olur.
async function reddedilensiz<T extends { konumId: number; partiId: number | null; kaliteDurumu: string; serbest: string }>(db: Db, malzemeId: number, statuId: number | null, satirlar: T[]): Promise<T[]> {
  const konumlar = [...new Set(satirlar.filter((k) => k.kaliteDurumu === 'red').map((k) => k.konumId))];
  if (konumlar.length === 0) return satirlar;
  const duran = await sorgular.ayrilanReddiDuran(db, malzemeId, statuId, konumlar);
  return satirlar.flatMap((k) => {
    const red = k.kaliteDurumu === 'red' ? binde(duran.find((d) => d.konumId === k.konumId && d.partiId === k.partiId)?.miktar ?? '0') : 0n;
    if (red <= 0n) return [k];
    const kalan = binde(k.serbest) - red;
    return kalan > 0n ? [{ ...k, serbest: bindenMetin(kalan) }] : [];
  });
}
export async function uretimGirdiKaynaklariToplu(
  db: Db, anahtarlar: readonly sorgular.GirdiKaynagiAnahtari[], istasyonKonumId: number, digerIstasyonlar = false, yalnizIstasyon = false,
): ReturnType<typeof sorgular.uretimGirdiKaynaklariToplu> {
  const emirleri = (a: sorgular.GirdiKaynagiAnahtari): number[] => (a.uretimEmriId === null ? [] : [a.uretimEmriId, ...(a.kollar ?? [])]);
  const besleyen = await besleyenIsler(db, [...new Set(anahtarlar.flatMap(emirleri))]);
  return sorgular.uretimGirdiKaynaklariToplu(db, anahtarlar.map((a) => ({ ...a, besleyenler: urunuOlanlar(besleyen, emirleri(a), a.malzemeId) })), istasyonKonumId, digerIstasyonlar, yalnizIstasyon);
}
// Parti, işi besleyen alt işin ürünü mü?
export async function besleyeninPartisiMi(db: Db, partiId: number, uretimEmriId: number): Promise<boolean> {
  const p = await sorgular.partiBul(db, partiId);
  if (p === null || p.uretimEmriId === null) return false;
  return urunuOlanlar(await besleyenIsler(db, [uretimEmriId]), [uretimEmriId], p.malzemeId).includes(p.uretimEmriId);
}
