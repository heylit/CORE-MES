import type { Db } from '#cekirdek/db.ts';
import { malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { adimUretimBilgileri, emirDugumleri as emirDugumleriOku, emirlerinDugumleri, uretimEmriOzeti, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { saltOkunurMu } from '../sorgular.ts';

// Çok adımı birden çözen okumanın işlem belleği: adımlar, emirleri ve düğümleri baştan tek seferde okunur, taşınan parça ve plan hesabı
// tek adımlık kodla bunlardan yürür. Olmasa sorgu sayısı adım sayısıyla büyür. Yalnız salt okunur işlemde doldurulur (yazma işleminde aynı
// kayıt işlem içinde değişebilir) ve işlem nesnesine bağlıdır, işlem bitince düşer. Yazma işleminde yalnız cozumKapsaminda boş açar ve
// sorulan emir, düğüm ve kart türü çağrı süresince saklanır.
type Adim = Awaited<ReturnType<typeof adimUretimBilgileri>> extends Map<number, infer A> ? A : never;
type Dugumler = Awaited<ReturnType<typeof emirDugumleriOku>>;
type EmirOzeti = Awaited<ReturnType<typeof uretimEmriOzeti>>;
interface AdimOkumasi { adimlar: Map<number, Adim>; emirler: Map<number, EmirOzeti>; dugumler: Map<number, Dugumler>; turler: Map<number, string> }
const okumalar = new WeakMap<Db, AdimOkumasi>();

// Sayımın stoğa yansıması aynı adımları defalarca çözer ve emrin ürününü, düğümlerini, kartı yazmaz. En dıştaki çağrı bitince ya da hata
// verince bellek düşer: aynı işlemdeki sonraki çağrı güncel kaydı okur. Adımın üretim bilgisi (son adım, girdi) saklanmaz: hatalı kaydı ve
// bölünme değiştirebilir. Rota ve statü çözümünün belleğini Reçete ve Rota tutar (kayıtsızken yalnız stoğunki açılır).
export type CozumKapsami = <T>(db: Db, is: () => Promise<T>) => Promise<T>;
let rotaKapsami: CozumKapsami = (_db, is) => is();
export function cozumKapsamiKaydet(kapsam: CozumKapsami): void { rotaKapsami = kapsam; }
const kapsamlar = new WeakMap<Db, { okuma: AdimOkumasi; acik: number }>();
export async function cozumKapsaminda<T>(db: Db, is: () => Promise<T>): Promise<T> {
  let kapsam = kapsamlar.get(db);
  // Salt okunur işlemin baştan okunmuş belleği kendisinindir, kapsam ona dokunmaz.
  if (kapsam === undefined && okumalar.has(db)) return rotaKapsami(db, is);
  if (kapsam === undefined) {
    kapsam = { okuma: { adimlar: new Map(), emirler: new Map(), dugumler: new Map(), turler: new Map() }, acik: 0 };
    kapsamlar.set(db, kapsam);
    okumalar.set(db, kapsam.okuma);
  }
  kapsam.acik += 1;
  try {
    return await rotaKapsami(db, is);
  } finally {
    kapsam.acik -= 1;
    if (kapsam.acik === 0) {
      kapsamlar.delete(db);
      if (okumalar.get(db) === kapsam.okuma) okumalar.delete(db);
    }
  }
}

// Yazma içindeki bir hesap (eksiğin karşılığı, mirasın gereği) stok ve iş yazmadan aynı ailenin adımlarını onlarca kez okur: üretim bilgileri
// yalnız o hesap sürerken saklanır, bitince düşer. Bölünmüş işte tek karar olmasa üç bin sorguyu aşar, onu bekleyen sayım süre sınırına takılırdı.
const hesaplar = new WeakMap<Db, Map<number, Adim>>();
export async function hesapKapsaminda<T>(db: Db, is: () => Promise<T>): Promise<T> {
  if (hesaplar.has(db)) return is();
  hesaplar.set(db, new Map());
  try { return await is(); } finally { hesaplar.delete(db); }
}
export const hesaptaMi = (db: Db): boolean => hesaplar.has(db);
export function hesabaYaz(db: Db, adimlar: ReadonlyMap<number, Adim>): void {
  const hesap = hesaplar.get(db);
  if (hesap !== undefined) for (const [id, a] of adimlar) hesap.set(id, a);
}

// 5175: yazma işleminin içinden kurulan liste (yazmaz, yalnız statü satırını açabilir) adımları okuma işlemindeki gibi baştan tek seferde okur;
// yoksa sorgu sayısı listedeki işle büyür. Bellek çağrıyla biter: komutun yazdığından sonra kurulan liste güncel kaydı okur. Dışarıda açık
// bir kapsam varsa onun kuralı geçerlidir, toplu okunmaz.
const topluOkuyanlar = new WeakSet<Db>();
export async function topluOkumaKapsaminda<T>(db: Db, is: () => Promise<T>): Promise<T> {
  if (kapsamlar.has(db) || await saltOkunurMu(db)) return is();
  return cozumKapsaminda(db, async () => {
    topluOkuyanlar.add(db);
    try { return await is(); } finally { topluOkuyanlar.delete(db); }
  });
}

// Okunan adımların emirlerini döner; toplu okuma kapsamı dışındaki yazma işleminde boş.
export async function adimlariOku(db: Db, isEmriIdleri: readonly number[]): Promise<number[]> {
  if (isEmriIdleri.length === 0 || !(topluOkuyanlar.has(db) || await saltOkunurMu(db))) return [];
  const adimlar = await adimUretimBilgileri(db, isEmriIdleri);
  const emirIdleri = [...new Set([...adimlar.values()].map((a) => a.uretimEmriId))];
  const emirler = await uretimEmriOzetleri(db, emirIdleri);
  const dugumler = await emirlerinDugumleri(db, emirIdleri, true);
  // Adımların taşıyabileceği kartlar: emrin ürünü, düğümlerin ürünü ve adımların girdileri.
  const kartlar = new Set([...emirler.values()].flatMap((e) => (e.malzemeNo === null ? [] : [e.malzemeNo])));
  for (const d of dugumler.values()) for (const x of d.values()) kartlar.add(x.malzemeNo);
  for (const a of adimlar.values()) for (const x of a.emirAdimlari) for (const g of x.girdiler) kartlar.add(g.malzemeNo);
  const ozetler = await malzemeOzetleri(db, [...kartlar]);
  const okunan: AdimOkumasi = {
    adimlar, emirler: new Map(emirIdleri.map((id) => [id, emirler.get(id) ?? null])), dugumler: new Map(emirIdleri.map((id) => [id, dugumler.get(id) ?? new Map()])),
    turler: new Map([...kartlar].map((id) => [id, ozetler.get(id)?.tur ?? ''])),
  };
  const kapsam = kapsamlar.get(db);
  if (kapsam === undefined) okumalar.set(db, okunan);
  else Object.assign(kapsam.okuma, okunan);
  return emirIdleri;
}

export const okunanAdim = (db: Db, isEmriId: number): Adim | undefined => okumalar.get(db)?.adimlar.get(isEmriId) ?? hesaplar.get(db)?.get(isEmriId);
export async function emirDugumleri(db: Db, uretimEmriId: number): Promise<Dugumler> {
  const okuma = okumalar.get(db);
  const dugumler = okuma?.dugumler.get(uretimEmriId) ?? await emirDugumleriOku(db, uretimEmriId, true);
  okuma?.dugumler.set(uretimEmriId, dugumler);
  return dugumler;
}
export async function emirOzeti(db: Db, uretimEmriId: number): Promise<EmirOzeti> {
  const okuma = okumalar.get(db);
  const okunan = okuma?.emirler.get(uretimEmriId);
  if (okunan !== undefined) return okunan;
  const emir = await uretimEmriOzeti(db, uretimEmriId);
  okuma?.emirler.set(uretimEmriId, emir);
  return emir;
}
// Sayım olayının başında emir yeniden okunur ve kapsamda kalır: olay sürerken stok emrin durumunu ve ürününü değiştirmez, aynı soruyu yeniden
// sormaz. Dıştaki bir kapsamın önceki okuması kullanılmaz, o arada emir bitmiş olabilir.
export async function emirOzetiniTazele(db: Db, uretimEmriId: number): Promise<void> {
  const okuma = okumalar.get(db);
  if (okuma === undefined) return;
  okuma.emirler.delete(uretimEmriId);
  await emirOzeti(db, uretimEmriId);
}
export async function kartTuru(db: Db, malzemeId: number): Promise<string> {
  const okuma = okumalar.get(db);
  const okunan = okuma?.turler.get(malzemeId);
  if (okunan !== undefined) return okunan;
  const tur = (await malzemeOzeti(db, malzemeId))?.tur ?? '';
  okuma?.turler.set(malzemeId, tur);
  return tur;
}
