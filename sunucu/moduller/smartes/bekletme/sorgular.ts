import type { Db } from '#cekirdek/db.ts';
import type { BekletmeIzi } from './kurallar.ts';

export const bekletmeIzleri = async (db: Db, isEmriIdleri: readonly number[] | null = null): Promise<Map<number, BekletmeIzi>> => new Map((await db.sorgu<BekletmeIzi & { id: number }>(
  `SELECT is_emri_id AS id, kapatti, hata, ardisik_hata AS "ardisikHata", sonraki_deneme AS "sonrakiDeneme" FROM smartes_bekletme WHERE $1::int[] IS NULL OR is_emri_id = ANY($1::int[])`,
  [isEmriIdleri])).map(({ id, ...iz }) => [id, iz]));

export const bekletmeKapatiyor = (db: Db, isEmriId: number, zaman: Date): Promise<unknown> => db.sorgu(
  `INSERT INTO smartes_bekletme (is_emri_id, kapatti) VALUES ($1, $2)
   ON CONFLICT (is_emri_id) DO UPDATE SET kapatti = EXCLUDED.kapatti, hata = NULL, sonraki_deneme = NULL`, [isEmriId, zaman]);

export const bekletmeKapatti = (db: Db, isEmriId: number): Promise<unknown> => db.sorgu(
  'UPDATE smartes_bekletme SET hata = NULL, sonraki_deneme = NULL, ardisik_hata = 0 WHERE is_emri_id = $1', [isEmriId]);

// Giden satırı bu arada silindiyse (bağ koparıldı) yazılmaz.
export const bekletmeHatasi = (db: Db, isEmriId: number, h: { hata: string; sonraki: Date; ardisik: number }): Promise<unknown> => db.sorgu(
  `INSERT INTO smartes_bekletme AS b (is_emri_id, hata, sonraki_deneme, ardisik_hata) SELECT is_emri_id, $2, $3, $4 FROM smartes_giden WHERE is_emri_id = $1
   ON CONFLICT (is_emri_id) DO UPDATE SET hata = EXCLUDED.hata, sonraki_deneme = EXCLUDED.sonraki_deneme, ardisik_hata = EXCLUDED.ardisik_hata`,
  [isEmriId, h.hata, h.sonraki, h.ardisik]);

// Kapanış bildirimi yalnız açık satıra gider.
export async function bekletmedeBitenler(db: Db, isEmriIdleri: readonly number[]): Promise<void> {
  if (isEmriIdleri.length > 0) await db.sorgu("UPDATE smartes_giden SET durum = 'gonderildi' WHERE is_emri_id = ANY($1::int[]) AND durum = 'kapandi' AND ozet IS NOT NULL", [isEmriIdleri]);
}

export async function bekletmeIziSil(db: Db, isEmriIdleri: readonly number[]): Promise<void> {
  if (isEmriIdleri.length > 0) await db.sorgu('DELETE FROM smartes_bekletme WHERE is_emri_id = ANY($1::int[])', [isEmriIdleri]);
}
