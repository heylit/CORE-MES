import type { Db } from '#cekirdek/db.ts';
import type { KuralGecisiKurali } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ISO } from '../ortak/sorgular.ts';

// 4213-2: terminalde "Sorarak geç" ile aşılan sunucu engelinin izi (yalnız eklenir).
export type KuralGecisiEylemi = 'baslat' | 'devam' | 'devral';
export type KuralGecisiKipi = 'sor' | 'gec';
export interface KuralGecisiYazisi {
  uretimEmriId: number; isEmriId: number | null; kisiId: number; kural: KuralGecisiKurali; kip: KuralGecisiKipi; eylem: KuralGecisiEylemi;
  gerekce: string | null; ayrinti: string; makineIdleri: readonly number[];
}
export async function kuralGecisiEkle(db: Db, y: KuralGecisiYazisi): Promise<void> {
  await db.sorgu(
    `INSERT INTO emir_adimi_kural_gecisi (uretim_emri_id, is_emri_id, kisi_id, kural, kip, eylem, gerekce, ayrinti, makine_idleri)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::int[])`,
    [y.uretimEmriId, y.isEmriId, y.kisiId, y.kural, y.kip, y.eylem, y.gerekce, y.ayrinti, [...y.makineIdleri]],
  );
}
export interface KuralGecisiSatiri {
  id: number; uretimEmriId: number; isEmriId: number | null; kisiId: number; kural: KuralGecisiKurali; kip: KuralGecisiKipi; eylem: KuralGecisiEylemi;
  gerekce: string | null; ayrinti: string; makineIdleri: number[]; zaman: string;
}
export function kuralGecisleriGetir(db: Db, uretimEmriIdleri: readonly number[]): Promise<KuralGecisiSatiri[]> {
  return db.sorgu<KuralGecisiSatiri>(
    `SELECT id, uretim_emri_id AS "uretimEmriId", is_emri_id AS "isEmriId", kisi_id AS "kisiId", kural, kip, eylem, gerekce, ayrinti,
            makine_idleri AS "makineIdleri", ${ISO('zaman')} AS zaman
       FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = ANY($1::int[]) ORDER BY id`,
    [[...uretimEmriIdleri]],
  );
}
