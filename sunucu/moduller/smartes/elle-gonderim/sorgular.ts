import type { Db } from '#cekirdek/db.ts';
import type { GonderimFarki } from './kurallar.ts';

export async function acikIstekler(db: Db, isEmirleri?: readonly number[]): Promise<Set<number>> {
  const r = await db.sorgu<{ id: number }>(
    `SELECT is_emri_id AS id FROM smartes_istek WHERE durum = 'bekliyor' AND islem = 'gonder' AND ($1::int[] IS NULL OR is_emri_id = ANY($1::int[]))`, [isEmirleri ?? null]);
  return new Set(r.map((x) => x.id));
}

// Açık isteği olan adıma ikinci istek yazılmaz (tekil dizin); dönen kimlikler yeni yazılanlardır.
export async function istekYaz(db: Db, isEmirleri: readonly number[], kisiId: number): Promise<Set<number>> {
  if (isEmirleri.length === 0) return new Set();
  const r = await db.sorgu<{ id: number }>(
    `INSERT INTO smartes_istek (is_emri_id, isteyen_id) SELECT x, $2 FROM unnest($1::int[]) AS x ORDER BY x
     ON CONFLICT (is_emri_id) WHERE durum = 'bekliyor' DO NOTHING RETURNING is_emri_id AS id`, [isEmirleri, kisiId]);
  return new Set(r.map((x) => x.id));
}

export async function istekKapat(db: Db, isEmirleri: readonly number[], sonuc: { durum: 'tamam' } | { durum: 'hata' | 'dustu'; ileti: string }, zaman: Date): Promise<void> {
  if (isEmirleri.length === 0) return;
  await db.sorgu(
    `UPDATE smartes_istek SET durum = $2, ileti = $3, kapanma = $4 WHERE is_emri_id = ANY($1::int[]) AND durum = 'bekliyor' AND islem = 'gonder'`,
    [isEmirleri, sonuc.durum, sonuc.durum === 'tamam' ? null : sonuc.ileti, zaman]);
}

// Reddedilip duran ya da bekleme süresindeki adım, kişi yeniden isteyince beklemeden denenir.
export async function denemeyiSifirla(db: Db, isEmirleri: readonly number[]): Promise<void> {
  if (isEmirleri.length === 0) return;
  await db.sorgu(`UPDATE smartes_giden SET sonraki_deneme = son_deneme, ardisik_hata = 0 WHERE is_emri_id = ANY($1::int[]) AND durum = 'hata'`, [isEmirleri]);
}

export async function farkYaz(db: Db, isEmriId: number, fark: readonly GonderimFarki[]): Promise<void> {
  await db.sorgu('UPDATE smartes_giden SET fark = $2::jsonb WHERE is_emri_id = $1', [isEmriId, fark.length === 0 ? null : JSON.stringify(fark)]);
}
