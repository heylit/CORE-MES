import type { Db } from '#cekirdek/db.ts';

export interface EskiAcik {
  isEmriId: number; no: string; ozet: string | null; durum: 'gonderildi' | 'hata' | 'kapandi'; sonHata: string | null; sonrakiDeneme: Date | null; eslenmis: boolean; istendi: Date | null;
}
export const eskiAciklar = (db: Db, kilitlenecek: readonly number[] | null = null): Promise<EskiAcik[]> => db.sorgu<EskiAcik>(
  `SELECT e.is_emri_id AS "isEmriId", g.smartes_is_emri_no AS no, g.ozet, g.durum, g.son_hata AS "sonHata", g.sonraki_deneme AS "sonrakiDeneme", g.smartes_id IS NOT NULL AS eslenmis, e.istendi
     FROM smartes_eski_acik e JOIN smartes_giden g USING (is_emri_id)
    WHERE $1::int[] IS NULL OR e.is_emri_id = ANY($1::int[]) ORDER BY e.is_emri_id${kilitlenecek === null ? '' : ' FOR UPDATE'}`, [kilitlenecek]);

export async function eskiAcikSil(db: Db, isEmriIdleri: readonly number[]): Promise<void> {
  if (isEmriIdleri.length > 0) await db.sorgu('DELETE FROM smartes_eski_acik WHERE is_emri_id = ANY($1::int[])', [isEmriIdleri]);
}

// Bekleyen ya da durmuş kapanış beklemeden yeniden denenir.
export async function eskiAcikIste(db: Db, isEmriIdleri: readonly number[], zaman: Date): Promise<void> {
  await db.sorgu('UPDATE smartes_eski_acik SET istendi = $2 WHERE is_emri_id = ANY($1::int[])', [isEmriIdleri, zaman]);
  await db.sorgu("UPDATE smartes_giden SET sonraki_deneme = son_deneme, ardisik_hata = 0 WHERE is_emri_id = ANY($1::int[]) AND durum = 'hata'", [isEmriIdleri]);
}

// Numaranın SmartES'ten son okunan kopyası: açık kaydı var mı.
export const aynadaAcikMi = async (db: Db, nolar: readonly string[]): Promise<Map<string, boolean>> => new Map((await db.sorgu<{ no: string; acik: boolean }>(
  'SELECT smartes_no AS no, bool_or(NOT pasif AND NOT bitti AND NOT silindi) AS acik FROM smartes_is_emri WHERE smartes_no = ANY($1::text[]) GROUP BY smartes_no', [nolar])).map((x) => [x.no, x.acik]));

const imliler = async (db: Db, isEmriIdleri: readonly number[], istendi: boolean): Promise<Set<number>> => new Set((await db.sorgu<{ id: number }>(
  'SELECT is_emri_id AS id FROM smartes_eski_acik WHERE (istendi IS NOT NULL) = $2 AND is_emri_id = ANY($1::int[])', [isEmriIdleri, istendi])).map((x) => x.id));
export const istenmemisEskiAciklar = (db: Db, isEmriIdleri: readonly number[]): Promise<Set<number>> => imliler(db, isEmriIdleri, false);
export const istenenEskiAciklar = (db: Db, isEmriIdleri: readonly number[]): Promise<Set<number>> => imliler(db, isEmriIdleri, true);

// Seçilmiş ve şimdi denenebilecek kapanış kaldı mı.
export const istenenKapanisVarMi = async (db: Db, simdi: Date): Promise<boolean> => await db.tek(
  `SELECT 1 FROM smartes_eski_acik e JOIN smartes_giden g USING (is_emri_id)
    WHERE e.istendi IS NOT NULL AND (g.durum = 'gonderildi' OR (g.durum = 'hata' AND g.sonraki_deneme <= $1)) LIMIT 1`, [simdi]) !== null;

// Süren çalışmanın bilindiği an: çalışma kayıtlarının son okunması.
export const calismaOkumasi = async (db: Db): Promise<Date | null> => (await db.tek<{ an: Date }>("SELECT son_deneme AS an FROM smartes_okuma WHERE kaynak = 'is-emri-durumu' AND son_sonuc = 'tamam'"))?.an ?? null;
