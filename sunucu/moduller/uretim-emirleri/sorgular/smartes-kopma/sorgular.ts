import type { Db } from '#cekirdek/db.ts';
import { ISO } from '../ortak/sorgular.ts';

// 4850: SmartES bağı koparılan emir ile aynı SmartES işine açılan yeni emir.
export const smartesBaglariniSok = async (db: Db, emirId: number): Promise<Map<number, number>> => new Map((await db.sorgu<{ id: number; smartesId: string }>(
  `WITH eski AS (SELECT id, smartes_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND smartes_id IS NOT NULL ORDER BY id FOR UPDATE)
   UPDATE uretim_emirleri_is_emri i SET smartes_id = NULL FROM eski WHERE i.id = eski.id RETURNING i.id, eski.smartes_id::text AS "smartesId"`, [emirId])).map((x) => [x.id, Number(x.smartesId)]));

// Yönetim alanlarının işareti (uretim_emri_smartes_kilidi): yeni emir SmartES yönetiminde açılır, yalnız eşitleme anı yazılır.
export async function esitlemeAniYaz(db: Db, emirId: number, zaman: Date): Promise<void> {
  await db.sorgu("SELECT set_config('tmiv2.smartes_devri', 'evet', true)");
  await db.sorgu('UPDATE uretim_emri SET smartes_esitleme_ani = $2 WHERE id = $1', [emirId, zaman]);
  await db.sorgu("SELECT set_config('tmiv2.smartes_devri', '', true)");
}

export interface KopmaAdimi { isEmriId: number; smartesId: number; smartesAdet: number; coreAdet: number; kapanan: number; kapananFire: number }
export interface KopmaKaydi { eskiEmirId: number; yeniEmirId: number; gerekce: string; kisiId: number; kapananSayim: number; kapananHareket: number }
export async function kopmaYaz(db: Db, g: KopmaKaydi & { zaman: Date; adimlar: readonly KopmaAdimi[] }): Promise<void> {
  const { id } = (await db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_smartes_kopma (eski_emir_id, yeni_emir_id, gerekce, kisi_id, zaman, kapanan_sayim, kapanan_hareket) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [g.eskiEmirId, g.yeniEmirId, g.gerekce, g.kisiId, g.zaman, g.kapananSayim, g.kapananHareket]))!;
  const a = g.adimlar;
  await db.sorgu(
    `INSERT INTO uretim_emirleri_smartes_kopma_adimi (kopma_id, eski_is_emri_id, smartes_id, smartes_adet, core_adet, kapanan, kapanan_fire)
     SELECT $1, x.* FROM unnest($2::int[], $3::bigint[], $4::int[], $5::int[], $6::int[], $7::int[]) AS x`,
    [id, a.map((x) => x.isEmriId), a.map((x) => x.smartesId), a.map((x) => x.smartesAdet), a.map((x) => x.coreAdet), a.map((x) => x.kapanan), a.map((x) => x.kapananFire)]);
}

// Emrin yerine açıldığı emir (eski) ve yerine açılan emir (yeni).
export interface EmirBagi { id: number; no: string }
export interface KopmaIzi extends Omit<KopmaKaydi, 'eskiEmirId' | 'yeniEmirId'> { eski: EmirBagi; yeni: EmirBagi; zaman: string; adimlar: { opNo: number; smartesAdet: number; coreAdet: number; kapanan: number; kapananFire: number }[] }
export async function kopmaIzleri(db: Db, emirId: number): Promise<KopmaIzi[]> {
  const kopmalar = await db.sorgu<Omit<KopmaIzi, 'eski' | 'yeni' | 'adimlar'> & { id: number; eskiId: number; eskiNo: string; yeniId: number; yeniNo: string }>(
    `SELECT k.id, k.gerekce, k.kisi_id AS "kisiId", ${ISO('k.zaman')} AS zaman, k.kapanan_sayim AS "kapananSayim", k.kapanan_hareket AS "kapananHareket",
            e.id AS "eskiId", e.emir_no AS "eskiNo", y.id AS "yeniId", y.emir_no AS "yeniNo"
       FROM uretim_emirleri_smartes_kopma k JOIN uretim_emri e ON e.id = k.eski_emir_id JOIN uretim_emri y ON y.id = k.yeni_emir_id
      WHERE k.eski_emir_id = $1 OR k.yeni_emir_id = $1 ORDER BY k.id DESC`, [emirId]);
  if (kopmalar.length === 0) return [];
  const adimlar = await db.sorgu<KopmaIzi['adimlar'][number] & { kopmaId: number }>(
    `SELECT a.kopma_id AS "kopmaId", i.op_no AS "opNo", a.smartes_adet AS "smartesAdet", a.core_adet AS "coreAdet", a.kapanan, a.kapanan_fire AS "kapananFire"
       FROM uretim_emirleri_smartes_kopma_adimi a JOIN uretim_emirleri_is_emri i ON i.id = a.eski_is_emri_id WHERE a.kopma_id = ANY($1::int[]) ORDER BY i.sira`, [kopmalar.map((k) => k.id)]);
  return kopmalar.map(({ id, eskiId, eskiNo, yeniId, yeniNo, ...k }) => ({
    ...k, eski: { id: eskiId, no: eskiNo }, yeni: { id: yeniId, no: yeniNo }, adimlar: adimlar.filter((a) => a.kopmaId === id).map(({ kopmaId: _, ...a }) => a),
  }));
}
export const yerineAcilanEmir = (db: Db, emirId: number): Promise<EmirBagi | null> => db.tek<EmirBagi>(
  'SELECT y.id, y.emir_no AS no FROM uretim_emirleri_smartes_kopma k JOIN uretim_emri y ON y.id = k.yeni_emir_id WHERE k.eski_emir_id = $1', [emirId]);

// Emrin yerine açıldığı bütün eski emirler: bağı art arda koparılan işte zincir uzar. adimlar: eski adımın bugün aynı SmartES satırını taşıyan
// adımı (yeni emirde).
export interface KopmaZinciri { emirler: number[]; adimlar: Map<number, number> }
export async function kopmaZinciri(db: Db, emirId: number): Promise<KopmaZinciri> {
  const r = await db.sorgu<{ emir: number; eski: number | null; yeni: number | null }>(
    `WITH RECURSIVE z AS (
       SELECT k.id, k.eski_emir_id FROM uretim_emirleri_smartes_kopma k WHERE k.yeni_emir_id = $1
       UNION ALL SELECT k.id, k.eski_emir_id FROM z JOIN uretim_emirleri_smartes_kopma k ON k.yeni_emir_id = z.eski_emir_id)
     SELECT z.eski_emir_id AS emir, a.eski_is_emri_id AS eski, i.id AS yeni
       FROM z LEFT JOIN uretim_emirleri_smartes_kopma_adimi a ON a.kopma_id = z.id LEFT JOIN uretim_emirleri_is_emri i ON i.smartes_id = a.smartes_id AND i.uretim_emri_id = $1`, [emirId]);
  return { emirler: [...new Set(r.map((x) => x.emir))], adimlar: new Map(r.flatMap((x) => (x.eski === null || x.yeni === null ? [] : [[x.eski, x.yeni] as const]))) };
}
