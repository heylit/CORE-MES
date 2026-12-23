import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { DevreyeHammadde } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { DOGRUDAN_ACIK, TEK_GIDEN } from '../../sorgular.ts';

// 4760: devreye almanın SmartES okumaları ve kendi kaydı; SmartES'e istek atılmaz.
export interface DevreyeAynaSatiri {
  isEmriId: number; uretilen: number | null;
  // Tabanı (açılıştan önceki adet) yazılmış, açılıştan sonraki geçmişi okunmuş ve son üretim sayımları aynadan sonra okunmuş mu.
  tabanli: boolean; gecmisBitti: boolean; gecmisHata: string | null; sayimGuncel: boolean;
}

// Sayım okuması aynanın o satırı okuduğu anı geçmediyse aynadaki adedin bir kısmı henüz sayım kaydı olarak gelmemiştir.
export async function devreyeAynasi(db: Db, isEmriIdleri: readonly number[]): Promise<DevreyeAynaSatiri[]> {
  if (isEmriIdleri.length === 0) return [];
  const r = await db.sorgu<Omit<DevreyeAynaSatiri, 'uretilen'> & { uretilen: string | null }>(
    `SELECT e.adim_id AS "isEmriId", sum(e.uretilen)::text AS uretilen, bool_and(e.taban_yazilan IS NOT NULL) AS tabanli, bool_and(e.gecmis_sayim_bitti IS NOT NULL) AS "gecmisBitti",
            max(e.gecmis_sayim_hata) AS "gecmisHata", COALESCE((SELECT o.son_bitis FROM smartes_okuma o WHERE o.kaynak = 'is-emri-durumu') >= max(e.son_okuma), false) AS "sayimGuncel"
       FROM smartes_is_emri e WHERE e.adim_id = ANY($1::int[]) AND e.durum = 'alindi' GROUP BY e.adim_id`, [[...isEmriIdleri]]);
  return r.map((x) => ({ ...x, uretilen: x.uretilen === null ? null : Number(x.uretilen) }));
}

// Adım başına yazılmayı bekleyen (karar ya da hata) ve reddedilmiş sağlam adet.
export async function devreyeBekleyenleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { bekleyen: number; reddedilen: number }>> {
  if (isEmriIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ id: number; bekleyen: number; reddedilen: number }>(
    `SELECT g.is_emri_id AS id, COALESCE(sum(o.adet) FILTER (WHERE o.durum IN ('bekliyor', 'hata')), 0)::int AS bekleyen,
            COALESCE(sum(o.adet) FILTER (WHERE o.durum = 'reddedildi'), 0)::int AS reddedilen
       FROM smartes_is_emri_durumu d JOIN smartes_adet_onayi o ON o.smartes_id = d.smartes_id AND o.tur = 'saglam' AND o.durum <> 'onaylandi'
       ${TEK_GIDEN}
      WHERE d.is_emri_no IN (SELECT e.smartes_no FROM smartes_is_emri e WHERE e.adim_id = ANY($1::int[])) AND g.is_emri_id = ANY($1::int[])
      GROUP BY g.is_emri_id`, [[...isEmriIdleri]]);
  return new Map(r.map((x) => [x.id, { bekleyen: x.bekleyen, reddedilen: x.reddedilen }]));
}

// ---- Devreye alma kaydı ------------------------------------------------------------------------------------------------------------
export interface DevreyeSatiri { tur: 'fark' | 'girdi' | 'eksik' | 'fazla'; isEmriId: number; malzemeId: number | null; oncekiOpNo: number | null; adet: number; onerilen: number | null; miktar: string | null }
export async function devreyeAlmaYaz(
  db: Db, g: { uretimEmriId: number; kisiId: number; gerekce: string; hammadde: DevreyeHammadde | null; kalan: boolean; gecmisAdet: number; satirlar: readonly DevreyeSatiri[] },
): Promise<number> {
  const { id } = (await db.tek<{ id: number }>(
    'INSERT INTO smartes_devreye_alma (uretim_emri_id, yazan_kisi_id, gerekce, hammadde, kalan, gecmis_adet) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    [g.uretimEmriId, g.kisiId, g.gerekce, g.hammadde, g.kalan, g.gecmisAdet]))!;
  await db.sorgu(
    `INSERT INTO smartes_devreye_alma_satiri (devreye_alma_id, tur, is_emri_id, malzeme_id, onceki_op_no, adet, onerilen, miktar)
     SELECT $1, x.* FROM unnest($2::text[], $3::int[], $4::int[], $5::int[], $6::int[], $7::int[], $8::numeric[]) AS x`,
    [id, g.satirlar.map((x) => x.tur), g.satirlar.map((x) => x.isEmriId), g.satirlar.map((x) => x.malzemeId), g.satirlar.map((x) => x.oncekiOpNo), g.satirlar.map((x) => x.adet),
      g.satirlar.map((x) => x.onerilen), g.satirlar.map((x) => x.miktar)]);
  return id;
}

// Adım ve malzeme başına karara bağlanmış hammadde adedi: düşülen de "düşme" denen de. Önerilenden çok yazılan pay (hurda) sayılmaz.
export async function kapananGirdiler(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; malzemeId: number; adet: number }[]> {
  if (isEmriIdleri.length === 0) return [];
  return db.sorgu(
    `SELECT is_emri_id AS "isEmriId", malzeme_id AS "malzemeId", sum(LEAST(adet, COALESCE(onerilen, adet)))::int AS adet
       FROM smartes_devreye_alma_satiri WHERE tur = 'girdi' AND is_emri_id = ANY($1::int[]) GROUP BY 1, 2`, [[...isEmriIdleri]]);
}

// Emrin son devreye alması.
export async function sonDevreyeAlmalar(db: Db, emirIdleri: readonly number[]): Promise<Map<number, { kalan: boolean; gecmisAdet: number }>> {
  if (emirIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ emir: number; kalan: boolean; gecmisAdet: number }>(
    `SELECT DISTINCT ON (uretim_emri_id) uretim_emri_id AS emir, kalan, gecmis_adet AS "gecmisAdet" FROM smartes_devreye_alma
      WHERE uretim_emri_id = ANY($1::int[]) ORDER BY uretim_emri_id, id DESC`, [[...emirIdleri]]);
  return new Map(r.map((x) => [x.emir, { kalan: x.kalan, gecmisAdet: x.gecmisAdet }]));
}

export interface DevreyeKaydiHam { id: number; zaman: string; kisiId: number; gerekce: string; hammadde: DevreyeHammadde | null; satirlar: DevreyeSatiri[] }
export async function devreyeKayitlari(db: Db, uretimEmriId: number): Promise<DevreyeKaydiHam[]> {
  const kayitlar = await db.sorgu<Omit<DevreyeKaydiHam, 'satirlar'>>(
    `SELECT id, ${zamanMetni('zaman')} AS zaman, yazan_kisi_id AS "kisiId", gerekce, hammadde FROM smartes_devreye_alma WHERE uretim_emri_id = $1 ORDER BY id DESC`, [uretimEmriId]);
  if (kayitlar.length === 0) return [];
  const satirlar = await db.sorgu<DevreyeSatiri & { almaId: number }>(
    `SELECT devreye_alma_id AS "almaId", tur, is_emri_id AS "isEmriId", malzeme_id AS "malzemeId", onceki_op_no AS "oncekiOpNo", adet, onerilen, miktar::text AS miktar
       FROM smartes_devreye_alma_satiri WHERE devreye_alma_id = ANY($1::int[]) ORDER BY id`, [kayitlar.map((x) => x.id)]);
  return kayitlar.map((k) => ({ ...k, satirlar: satirlar.filter((x) => x.almaId === k.id).map(({ almaId: _, ...x }) => x) }));
}

// ---- Takılı sayımlar ---------------------------------------------------------------------------------------------------------------
export const emrinDurumSatirlari = async (db: Db, isEmriIdleri: readonly number[]): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `SELECT d.smartes_id::float8 AS id FROM smartes_is_emri_durumu d
    WHERE d.is_emri_no IN (SELECT e.smartes_no FROM smartes_is_emri e WHERE e.adim_id = ANY($1::int[]))`, [[...isEmriIdleri]])).map((x) => x.id);
export const acikSayimlar = (db: Db, k: { smartesIdleri: readonly number[]; redIdleri: readonly number[] }): Promise<{ id: number; bekleme: string | null; hata: string | null }[]> => db.sorgu(
  `SELECT o.id::int AS id, o.bekleme, o.hata FROM smartes_adet_onayi o
    WHERE ${DOGRUDAN_ACIK} AND (o.smartes_id = ANY($1::bigint[]) OR o.red_id = ANY($2::bigint[])) ORDER BY o.id`, [[...k.smartesIdleri], [...k.redIdleri]]);
