import type { Db } from '#cekirdek/db.ts';
import { besleyenIsler } from '../../uretim-emirleri/disari.ts';
import * as sorgular from '../sorgular.ts';

// 5551: girdi adayı okumalarının tek yeri. İşi besleyen alt işin serbest ürünü de adaydır; başka işin partisi değildir.
type Besleyen = Awaited<ReturnType<typeof besleyenIsler>>[number];
const urunuOlanlar = (l: readonly Besleyen[], emirler: readonly number[], malzemeId: number): number[] =>
  [...new Set(l.filter((x) => x.malzemeId === malzemeId && emirler.includes(x.emirId)).map((x) => x.id))];

export async function uretimGirdiKaynaklari(
  db: Db, malzemeId: number, statuId: number | null, istasyonKonumId: number, uretimEmriId: number | null, digerIstasyonlar = false, tumKalite = false, kollar: readonly number[] = [],
): ReturnType<typeof sorgular.uretimGirdiKaynaklari> {
  const emirler = uretimEmriId === null ? [] : [uretimEmriId, ...kollar];
  return sorgular.uretimGirdiKaynaklari(db, malzemeId, statuId, istasyonKonumId, uretimEmriId, digerIstasyonlar, tumKalite, kollar, urunuOlanlar(await besleyenIsler(db, emirler), emirler, malzemeId));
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
