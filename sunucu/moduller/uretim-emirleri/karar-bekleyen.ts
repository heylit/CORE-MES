import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { BEKLEME_NEDENI_ADLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { BeklemeNedeni } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { durduranKarar, durduranKararAdi, durduranKararCikisi, durduranKararGunIhlali, durduranKararIhlali, katilanHurdaKararlari } from './karar-bekleyen-kurallar.ts';
import type { DegisiklikKarari, DurduranKarar, KararZinciri, KatilanHurdaKarari } from './karar-bekleyen-kurallar.ts';
import { grupla } from './kurallar.ts';
import * as s from './sorgular.ts';

// Değişiklik yönetimi üst katta olduğundan kararları çözücüyle gelir; bağı kablolama kurar. Bağ yoksa hiçbir emir bu nedenle durmaz.
export type DegisiklikKarariCozucusu = (db: Db, emirIdleri: readonly number[]) => Promise<readonly DegisiklikKarari[]>;
let kararCozucusu: DegisiklikKarariCozucusu | null = null;
export function degisiklikKarariCozucusuKaydet(c: DegisiklikKarariCozucusu | null): DegisiklikKarariCozucusu | null {
  const onceki = kararCozucusu;
  kararCozucusu = c;
  return onceki;
}

// 4952: parçada yürürlükte olan ama müşterinin onayını bekleyen revizyonlar; aynı nedenle çözücüyle gelir. Yalnız bilgidir, emri durdurmaz.
export type MusteriOnayiCozucusu = (db: Db, malzemeId: number) => Promise<{ talepNo: string; ad: string }[]>;
let musteriOnayiCozucusu: MusteriOnayiCozucusu | null = null;
export function musteriOnayiCozucusuKaydet(c: MusteriOnayiCozucusu | null): MusteriOnayiCozucusu | null {
  const onceki = musteriOnayiCozucusu;
  musteriOnayiCozucusu = c;
  return onceki;
}
export const musteriOnayiBekleyenler = async (db: Db, malzemeNo: number | null): Promise<{ talepNo: string; ad: string }[]> =>
  (musteriOnayiCozucusu === null || malzemeNo === null ? [] : musteriOnayiCozucusu(db, malzemeNo));

// Planlı ve başlamış emirlerin zinciri ve o zincirdeki kararlar; sorgu sayısı emir sayısıyla büyümez.
async function emirKararlari(db: Db, emirIdleri: readonly number[]): Promise<{ zincir: readonly KararZinciri[]; kararlar: readonly DegisiklikKarari[] }> {
  if (kararCozucusu === null || emirIdleri.length === 0) return { zincir: [], kararlar: [] };
  const zincir = await s.kararZincirleri(db, emirIdleri);
  return { zincir, kararlar: zincir.length === 0 ? [] : await kararCozucusu(db, [...new Set(zincir.map((z) => z.kaynakId))]) };
}
export async function durduranKararlar(db: Db, emirIdleri: readonly number[]): Promise<Map<number, DurduranKarar>> {
  const { zincir, kararlar } = await emirKararlari(db, emirIdleri);
  if (kararlar.length === 0) return new Map();
  return new Map([...grupla(zincir, (z) => z.emirId)].flatMap(([id, z]) => {
    const d = durduranKarar(z, kararlar);
    return d === null ? [] : [[id, d] as const];
  }));
}

// Hurda kararı katılmış kolda kalan parçalar; emir durmaz, başlatma ve emir sayfası uyarır.
export async function emreKatilanHurdaKararlari(db: Db, emirId: number): Promise<KatilanHurdaKarari[]> {
  const { zincir, kararlar } = await emirKararlari(db, [emirId]);
  return katilanHurdaKararlari(zincir, kararlar);
}

export interface EmirBeklemesi { uretimEmriId: number; neden: BeklemeNedeni; ad: string; not: string | null; kisiId: number; zaman: string; karar: DurduranKarar | null }
// Emrin beklemesi, gösterim için: değişiklik emri kararı elle bekletmeden önce gelir. Elle bekletme ve kaldırma yalnız kendi defterini
// okur (aktifBekletmeler): karar beklemesi elle kaldırılamaz.
export async function emirBeklemeleri(db: Db, emirIdleri: readonly number[]): Promise<EmirBeklemesi[]> {
  const kararlar = await durduranKararlar(db, emirIdleri);
  const elle = (await s.aktifBekletmeler(db, emirIdleri)).filter((b) => !kararlar.has(b.uretimEmriId));
  return [
    ...[...kararlar].map(([uretimEmriId, d]) => ({
      uretimEmriId, neden: 'degisiklik' as const, ad: durduranKararAdi(d), not: durduranKararCikisi(d), kisiId: d.kisiId, zaman: d.zaman, karar: d,
    })),
    ...elle.map((b) => ({ ...b, ad: BEKLEME_NEDENI_ADLARI[b.neden], karar: null })),
  ];
}

// Emir kilitlendikten sonra çağrılır. "Emir beklemede" ayarı gevşetilmiş olsa da durdurur; gerekçeyle geçilmez.
export async function kararBeklemesiniDenetle(db: Db, emirId: number, an: string | null): Promise<void> {
  const ihlal = durduranKararIhlali((await durduranKararlar(db, [emirId])).get(emirId) ?? null, an);
  if (ihlal !== null) throw cakisma(ihlal);
}
export async function gecmisGirisKarariniDenetle(db: Db, emirId: number, gun: string): Promise<void> {
  const d = (await durduranKararlar(db, [emirId])).get(emirId) ?? null;
  const ihlal = d === null ? null : durduranKararGunIhlali(d, gun, tesisGunu(Date.parse(d.zaman)));
  if (ihlal !== null) throw cakisma(ihlal);
}
