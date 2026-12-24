import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { BEKLEME_NEDENI_ADLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { BeklemeNedeni } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { durduranKarar, durduranKararAdi, durduranKararCikisi, durduranKararGunIhlali, durduranKararIhlali } from './karar-bekleyen-kurallar.ts';
import type { DegisiklikKarari, DurduranKarar } from './karar-bekleyen-kurallar.ts';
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

// Planlı ve başlamış emirlerden değişiklik emri kararıyla duranlar; sorgu sayısı emir sayısıyla büyümez.
async function durduranKararlar(db: Db, emirIdleri: readonly number[]): Promise<Map<number, DurduranKarar>> {
  if (kararCozucusu === null || emirIdleri.length === 0) return new Map();
  const zincir = await s.kararZincirleri(db, emirIdleri);
  const kararlar = zincir.length === 0 ? [] : await kararCozucusu(db, [...new Set(zincir.map((z) => z.kaynakId))]);
  if (kararlar.length === 0) return new Map();
  return new Map([...grupla(zincir, (z) => z.emirId)].flatMap(([id, z]) => {
    const d = durduranKarar(z, kararlar);
    return d === null ? [] : [[id, d] as const];
  }));
}

export interface EmirBeklemesi { uretimEmriId: number; neden: BeklemeNedeni; ad: string; not: string | null; kisiId: number; zaman: string }
// Emrin beklemesi, gösterim için: değişiklik emri kararı elle bekletmeden önce gelir. Elle bekletme ve kaldırma yalnız kendi defterini
// okur (aktifBekletmeler): karar beklemesi elle kaldırılamaz.
export async function emirBeklemeleri(db: Db, emirIdleri: readonly number[]): Promise<EmirBeklemesi[]> {
  const kararlar = await durduranKararlar(db, emirIdleri);
  const elle = (await s.aktifBekletmeler(db, emirIdleri)).filter((b) => !kararlar.has(b.uretimEmriId));
  return [
    ...[...kararlar].map(([uretimEmriId, d]) => ({
      uretimEmriId, neden: 'degisiklik' as const, ad: durduranKararAdi(d), not: durduranKararCikisi(d), kisiId: d.kisiId, zaman: d.zaman,
    })),
    ...elle.map((b) => ({ ...b, ad: BEKLEME_NEDENI_ADLARI[b.neden] })),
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
