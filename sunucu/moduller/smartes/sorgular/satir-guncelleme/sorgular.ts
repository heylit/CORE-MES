import type { Db } from '#cekirdek/db.ts';
import type { SatirIzi } from '../../satir-guncelleme-kurallar.ts';

// 4850: devralınmış emrin SmartES satırına giden adet ve kapanışın izi. smartes_giden'e yazılmaz: orası CORE'un SmartES'te açtığı iş emirleridir.
export async function satirIzleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, SatirIzi>> {
  if (isEmriIdleri.length === 0) return new Map();
  return new Map((await db.sorgu<SatirIzi & { isEmriId: number }>(
    `SELECT is_emri_id AS "isEmriId", core_taban AS "coreTaban", smartes_taban AS "smartesTaban", core_adet AS "coreAdet", kapanis, son_gonderim AS "sonGonderim", denenen, hata,
            ardisik_hata AS "ardisikHata", sonraki_deneme AS "sonrakiDeneme"
       FROM smartes_satir_guncelleme WHERE is_emri_id = ANY($1::int[])`, [[...isEmriIdleri]])).map(({ isEmriId, ...x }) => [isEmriId, x]));
}

// Taban ilk görüldüğünde (devralmada) yazılır ve değişmez; adım başka SmartES satırına bağlandıysa yeniden başlar.
export const tabanYaz = async (db: Db, l: readonly { isEmriId: number; smartesId: number; adet: number }[]): Promise<void> => {
  if (l.length === 0) return;
  await db.sorgu(
    `INSERT INTO smartes_satir_guncelleme AS g (is_emri_id, smartes_id, core_taban, smartes_taban, core_adet)
     SELECT x.adim, x.satir, x.adet, (SELECT CASE WHEN e.adet = trunc(e.adet) AND e.adet BETWEEN 1 AND 2147483647 THEN e.adet::int END FROM smartes_is_emri e WHERE e.smartes_id = x.satir), x.adet
       FROM unnest($1::int[], $2::bigint[], $3::int[]) AS x(adim, satir, adet)
     ON CONFLICT (is_emri_id) DO UPDATE SET smartes_id = EXCLUDED.smartes_id, core_taban = EXCLUDED.core_taban, smartes_taban = EXCLUDED.smartes_taban, core_adet = EXCLUDED.core_adet,
       kapanis = NULL, son_gonderim = NULL, denenen = NULL, hata = NULL, ardisik_hata = 0, sonraki_deneme = NULL
     WHERE g.smartes_id <> EXCLUDED.smartes_id`, [l.map((x) => x.isEmriId), l.map((x) => x.smartesId), l.map((x) => x.adet)]);
};

export interface AynaYeri { smartesId: number; no: string; acik: boolean; silindi: boolean; isEmriTarihi: Date | null; ayniNo: number }
// ayniNo: SmartES'te aynı numarayı taşıyan, silinmemiş satır sayısı (kapalılar da: güncelleme numarayla gider, hangisini değiştireceği bilinmez).
export const aynaYerleri = async (db: Db, smartesIdleri: readonly number[]): Promise<Map<number, AynaYeri>> => {
  if (smartesIdleri.length === 0) return new Map();
  return new Map((await db.sorgu<Omit<AynaYeri, 'smartesId'> & { smartesId: string }>(
    `SELECT e.smartes_id::text AS "smartesId", btrim(e.smartes_no) AS no, NOT (e.pasif OR e.bitti OR e.silindi) AS acik, e.silindi, e.is_emri_tarihi AS "isEmriTarihi",
            (SELECT count(*)::int FROM smartes_is_emri x WHERE btrim(x.smartes_no) = btrim(e.smartes_no) AND NOT x.silindi) AS "ayniNo"
       FROM smartes_is_emri e WHERE e.smartes_id = ANY($1::bigint[])`, [[...smartesIdleri]])).map((x) => [Number(x.smartesId), { ...x, smartesId: Number(x.smartesId) }]));
};

export const satirGitti = async (db: Db, g: { isEmriId: number; coreAdet: number; kapanis: 'bitti' | 'pasif' | null; zaman: Date | null }): Promise<void> => {
  await db.sorgu(
    `UPDATE smartes_satir_guncelleme SET core_adet = $2, kapanis = coalesce($3, kapanis), son_gonderim = coalesce($4, son_gonderim), denenen = NULL, hata = NULL, ardisik_hata = 0, sonraki_deneme = NULL
      WHERE is_emri_id = $1`, [g.isEmriId, g.coreAdet, g.kapanis, g.zaman]);
};
export const satirGitmedi = async (db: Db, g: { isEmriId: number; denenen: string; hata: string; sonraki: Date }): Promise<void> => {
  await db.sorgu(
    'UPDATE smartes_satir_guncelleme SET denenen = $2, hata = $3, ardisik_hata = ardisik_hata + 1, sonraki_deneme = $4 WHERE is_emri_id = $1', [g.isEmriId, g.denenen, g.hata, g.sonraki]);
};

export const kapanisiBosalt = async (db: Db, isEmriIdleri: readonly number[]): Promise<void> => {
  if (isEmriIdleri.length > 0) await db.sorgu('UPDATE smartes_satir_guncelleme SET kapanis = NULL WHERE is_emri_id = ANY($1::int[])', [[...isEmriIdleri]]);
};
