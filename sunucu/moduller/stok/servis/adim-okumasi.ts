import type { Db } from '#cekirdek/db.ts';
import { malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { adimUretimBilgileri, emirDugumleri as emirDugumleriOku, emirlerinDugumleri, uretimEmriOzeti, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { saltOkunurMu } from '../sorgular.ts';

// Çok adımı birden çözen okumanın işlem belleği: adımlar, emirleri ve düğümleri baştan tek seferde okunur, taşınan parça ve plan hesabı
// tek adımlık kodla bunlardan yürür. Olmasa sorgu sayısı adım sayısıyla büyür. Yalnız salt okunur işlemde doldurulur (yazma işleminde aynı
// kayıt işlem içinde değişebilir) ve işlem nesnesine bağlıdır, işlem bitince düşer.
type Adim = Awaited<ReturnType<typeof adimUretimBilgileri>> extends Map<number, infer A> ? A : never;
type Dugumler = Awaited<ReturnType<typeof emirDugumleriOku>>;
type EmirOzeti = Awaited<ReturnType<typeof uretimEmriOzeti>>;
interface AdimOkumasi { adimlar: Map<number, Adim>; emirler: Map<number, EmirOzeti>; dugumler: Map<number, Dugumler>; turler: Map<number, string> }
const okumalar = new WeakMap<Db, AdimOkumasi>();

// Okunan adımların emirlerini döner; yazma işleminde boş.
export async function adimlariOku(db: Db, isEmriIdleri: readonly number[]): Promise<number[]> {
  if (isEmriIdleri.length === 0 || !(await saltOkunurMu(db))) return [];
  const adimlar = await adimUretimBilgileri(db, isEmriIdleri);
  const emirIdleri = [...new Set([...adimlar.values()].map((a) => a.uretimEmriId))];
  const emirler = await uretimEmriOzetleri(db, emirIdleri);
  const dugumler = await emirlerinDugumleri(db, emirIdleri, true);
  // Adımların taşıyabileceği kartlar: emrin ürünü, düğümlerin ürünü ve adımların girdileri.
  const kartlar = new Set([...emirler.values()].flatMap((e) => (e.malzemeNo === null ? [] : [e.malzemeNo])));
  for (const d of dugumler.values()) for (const x of d.values()) kartlar.add(x.malzemeNo);
  for (const a of adimlar.values()) for (const x of a.emirAdimlari) for (const g of x.girdiler) kartlar.add(g.malzemeNo);
  const ozetler = await malzemeOzetleri(db, [...kartlar]);
  okumalar.set(db, {
    adimlar, emirler: new Map(emirIdleri.map((id) => [id, emirler.get(id) ?? null])), dugumler: new Map(emirIdleri.map((id) => [id, dugumler.get(id) ?? new Map()])),
    turler: new Map([...kartlar].map((id) => [id, ozetler.get(id)?.tur ?? ''])),
  });
  return emirIdleri;
}

export const okunanAdim = (db: Db, isEmriId: number): Adim | undefined => okumalar.get(db)?.adimlar.get(isEmriId);
export const emirDugumleri = async (db: Db, uretimEmriId: number): Promise<Dugumler> => okumalar.get(db)?.dugumler.get(uretimEmriId) ?? emirDugumleriOku(db, uretimEmriId, true);
export const emirOzeti = async (db: Db, uretimEmriId: number): Promise<EmirOzeti> => {
  const okunan = okumalar.get(db)?.emirler.get(uretimEmriId);
  return okunan === undefined ? uretimEmriOzeti(db, uretimEmriId) : okunan;
};
export async function kartTuru(db: Db, malzemeId: number): Promise<string> {
  const okuma = okumalar.get(db);
  const okunan = okuma?.turler.get(malzemeId);
  if (okunan !== undefined) return okunan;
  const tur = (await malzemeOzeti(db, malzemeId))?.tur ?? '';
  okuma?.turler.set(malzemeId, tur);
  return tur;
}
