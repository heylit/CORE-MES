import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { IadeKarariNedeni } from '#paylasilan/sozlesme/siparis-iadesi.ts';

export interface IadeKarariHam {
  id: number; malKabulSatiriId: number; siparisSatiriId: number; gonderilecek: string; gonderilmeyecek: string; neden: IadeKarariNedeni | null; aciklama: string | null;
  baslangic: string | null; kisiId: number; an: string;
}
const KARAR = `SELECT id::int AS id, mal_kabul_satiri_id::int AS "malKabulSatiriId", siparis_satiri_id AS "siparisSatiriId", gonderilecek::text AS gonderilecek,
    gonderilmeyecek::text AS gonderilmeyecek, neden, aciklama, ${zamanMetni('gonderme_baslangici')} AS baslangic, kisi_id AS "kisiId", ${zamanMetni('an')} AS an
  FROM siparisler_iade_karari`;
// İadenin bütün kararları, en yeni önce; ilki geçerlidir.
export const iadeKararlari = (db: Db, malKabulSatirlari: readonly number[]): Promise<IadeKarariHam[]> => malKabulSatirlari.length === 0 ? Promise.resolve([]) : db.sorgu<IadeKarariHam>(
  `${KARAR} WHERE mal_kabul_satiri_id = ANY($1::bigint[]) ORDER BY mal_kabul_satiri_id, siparisler_iade_karari.id DESC`, [[...new Set(malKabulSatirlari)]]);

export interface YeniIadeKarari {
  malKabulSatiriId: number; siparisSatiriId: number; gonderilecek: number; gonderilmeyecek: number; neden: IadeKarariNedeni | null; aciklama: string | null;
  // Boşsa ve gönderilecek adet varsa başlangıç şimdidir.
  baslangic: string | null; kisiId: number;
}
export const iadeKarariYaz = (db: Db, k: YeniIadeKarari): Promise<unknown> => db.sorgu(
  `INSERT INTO siparisler_iade_karari (mal_kabul_satiri_id, siparis_satiri_id, gonderilecek, gonderilmeyecek, neden, aciklama, gonderme_baslangici, kisi_id)
   VALUES ($1, $2, $3::numeric, $4::numeric, $5, $6, CASE WHEN $3::numeric > 0 THEN COALESCE($7::timestamptz, clock_timestamp()) END, $8)`,
  [k.malKabulSatiriId, k.siparisSatiriId, k.gonderilecek, k.gonderilmeyecek, k.neden, k.aciklama, k.baslangic, k.kisiId]);

export const iadeEsigi = async (db: Db): Promise<string | null> => (await db.tek<{ an: string }>(`SELECT ${zamanMetni('an')} AS an FROM siparisler_iade_esigi`))?.an ?? null;
