import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { DevreyeBitmisKarari, DevreyeHammadde } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import type { SonrakiSayim } from '../../devreye-alma-kurallar.ts';
import { DOGRUDAN_ACIK, TEK_GIDEN } from '../../sorgular.ts';

// 4760: devreye almanın SmartES okumaları ve kendi kaydı; SmartES'e istek atılmaz.
// Bağı koparılıp baştan alınan işte kopmaya kadar gelen kayıt eski emrindir; yeni emrin açılış adedindedir (o: smartes_adet_onayi, g: adımı).
const TABANDAN_SONRA = 'NOT EXISTS (SELECT 1 FROM smartes_is_emri b WHERE b.adim_id = g.is_emri_id AND b.taban_ani >= o.olusma)';
export interface DevreyeAynaSatiri {
  isEmriId: number; uretilen: number | null;
  // Tabanı (açılıştan önceki adet) yazılmış, açılıştan sonraki geçmişi okunmuş ve son üretim sayımları aynadan sonra okunmuş mu.
  tabanli: boolean; gecmisBitti: boolean; gecmisHata: string | null; sayimGuncel: boolean;
}

// Sayım okuması aynanın o satırı okuduğu anı geçmediyse aynadaki adedin bir kısmı henüz sayım kaydı olarak gelmemiştir.
export async function devreyeAynasi(db: Db, isEmriIdleri: readonly number[]): Promise<DevreyeAynaSatiri[]> {
  if (isEmriIdleri.length === 0) return [];
  const r = await db.sorgu<Omit<DevreyeAynaSatiri, 'uretilen'> & { uretilen: string | null }>(
    `SELECT e.adim_id AS "isEmriId", sum(CASE WHEN e.taban_ani >= e.son_okuma THEN GREATEST(e.uretilen, e.taban_uretilen) ELSE e.uretilen END)::text AS uretilen, bool_and(e.taban_yazilan IS NOT NULL) AS tabanli, bool_and(e.gecmis_sayim_bitti IS NOT NULL) AS "gecmisBitti",
            max(e.gecmis_sayim_hata) AS "gecmisHata", COALESCE((SELECT o.son_bitis FROM smartes_okuma o WHERE o.kaynak = 'is-emri-durumu') >= max(e.son_okuma), false) AS "sayimGuncel"
       FROM smartes_is_emri e WHERE e.adim_id = ANY($1::int[]) AND e.durum = 'alindi' GROUP BY e.adim_id`, [[...isEmriIdleri]]);
  return r.map((x) => ({ ...x, uretilen: x.uretilen === null ? null : Number(x.uretilen) }));
}

// Adım başına yazılmayı bekleyen (karar ya da hata), reddedilmiş ve terminalde sayıldığı için yazılmamış sağlam adet.
// Terminal işi adımın kendisiyse reddedilen adet CORE'un adedindedir (4874): ne reddedilen ne terminalde sayılır.
export async function devreyeBekleyenleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { bekleyen: number; reddedilen: number; terminalde: number }>> {
  if (isEmriIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ id: number; bekleyen: number; reddedilen: number; terminalde: number }>(
    `SELECT g.is_emri_id AS id, COALESCE(sum(o.adet) FILTER (WHERE o.durum IN ('bekliyor', 'hata')), 0)::int AS bekleyen,
            COALESCE(sum(o.adet) FILTER (WHERE o.durum = 'reddedildi' AND o.terminal_is_emri_id IS NULL), 0)::int AS reddedilen,
            COALESCE(sum(o.adet) FILTER (WHERE o.durum = 'reddedildi' AND o.terminal_is_emri_id <> g.is_emri_id), 0)::int AS terminalde
       FROM smartes_is_emri_durumu d JOIN smartes_adet_onayi o ON o.smartes_id = d.smartes_id AND o.tur = 'saglam' AND o.durum NOT IN ('onaylandi', 'kapandi')
       ${TEK_GIDEN}
      WHERE d.is_emri_no IN (SELECT e.smartes_no FROM smartes_is_emri e WHERE e.adim_id = ANY($1::int[])) AND g.is_emri_id = ANY($1::int[]) AND ${TABANDAN_SONRA}
      GROUP BY g.is_emri_id`, [[...isEmriIdleri]]);
  return new Map(r.map((x) => [x.id, { bekleyen: x.bekleyen, reddedilen: x.reddedilen, terminalde: x.terminalde }]));
}

// SmartES iş emrinin aynası okunduktan sonra gelen sağlam sayımlar, geliş sırasıyla. Reddedilen ve yazılmadan kapanan CORE'un adedinde olmadığından
// gelmez; başka adımın terminal işinde sayıldığı için yazılmayan ise farktan düşüldüğü için gelir (4851).
export async function aynadanSonrakiSayimlar(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, SonrakiSayim[]>> {
  const m = new Map<number, SonrakiSayim[]>();
  if (isEmriIdleri.length === 0) return m;
  const r = await db.sorgu<SonrakiSayim & { id: number }>(
    `SELECT g.is_emri_id AS id, d.is_emri_no AS no, o.adet
       FROM smartes_is_emri e JOIN smartes_is_emri_durumu d ON d.is_emri_no = e.smartes_no
       JOIN smartes_adet_onayi o ON o.smartes_id = d.smartes_id AND o.tur = 'saglam' AND o.olusma > e.son_okuma
        AND o.durum <> 'kapandi' AND (o.durum <> 'reddedildi' OR o.terminal_is_emri_id <> e.adim_id)
       ${TEK_GIDEN}
      WHERE e.adim_id = ANY($1::int[]) AND e.durum = 'alindi' AND g.is_emri_id = e.adim_id AND ${TABANDAN_SONRA}
      ORDER BY o.olusma, o.id`, [[...isEmriIdleri]]);
  for (const { id, ...x } of r) m.set(id, [...(m.get(id) ?? []), x]);
  return m;
}

// Adım başına, SmartES'in fire kaydı "sayım düzeltmesi" olarak yazıldığı için CORE'un sağlamından düşen adet; SmartES'in saydığı adet düşmez.
export async function yazilanSayimDuzeltmeleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number>> {
  if (isEmriIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ id: number; adet: number }>(
    `SELECT g.is_emri_id AS id, sum(o.adet)::int AS adet
       FROM smartes_red r JOIN smartes_adet_onayi o ON o.red_id = r.smartes_id AND o.tur = 'sayim-duzeltme' AND o.durum IN ('yazildi', 'onaylandi')
       CROSS JOIN LATERAL (SELECT r.is_emri_no, NULL::text AS operasyon_kodu) d
       ${TEK_GIDEN}
      WHERE r.is_emri_no IN (SELECT e.smartes_no FROM smartes_is_emri e WHERE e.adim_id = ANY($1::int[])) AND g.is_emri_id = ANY($1::int[]) AND ${TABANDAN_SONRA}
      GROUP BY g.is_emri_id`, [[...isEmriIdleri]]);
  return new Map(r.map((x) => [x.id, x.adet]));
}

// ---- Devreye alma kaydı ------------------------------------------------------------------------------------------------------------
export interface DevreyeSatiri { tur: 'fark' | 'girdi' | 'eksik' | 'fazla' | 'bitmis'; isEmriId: number; malzemeId: number | null; oncekiOpNo: number | null; adet: number; onerilen: number | null; miktar: string | null; konumId: number | null }
export async function devreyeAlmaYaz(
  db: Db, g: {
    uretimEmriId: number; kisiId: number; gerekce: string; hammadde: DevreyeHammadde | null; bitmisKarari: DevreyeBitmisKarari | null; kalan: boolean; gecmisAdet: number; satirlar: readonly DevreyeSatiri[];
  },
): Promise<number> {
  const { id } = (await db.tek<{ id: number }>(
    `INSERT INTO smartes_devreye_alma (uretim_emri_id, yazan_kisi_id, gerekce, hammadde, kalan, gecmis_adet, bitmis_karari, bitmis_soruldu)
     VALUES ($1, $2, $3, $4, $5, $6, $7, true) RETURNING id`,
    [g.uretimEmriId, g.kisiId, g.gerekce, g.hammadde, g.kalan, g.gecmisAdet, g.bitmisKarari]))!;
  await db.sorgu(
    `INSERT INTO smartes_devreye_alma_satiri (devreye_alma_id, tur, is_emri_id, malzeme_id, onceki_op_no, adet, onerilen, miktar, konum_id)
     SELECT $1, x.* FROM unnest($2::text[], $3::int[], $4::int[], $5::int[], $6::int[], $7::int[], $8::numeric[], $9::int[]) AS x`,
    [id, g.satirlar.map((x) => x.tur), g.satirlar.map((x) => x.isEmriId), g.satirlar.map((x) => x.malzemeId), g.satirlar.map((x) => x.oncekiOpNo), g.satirlar.map((x) => x.adet),
      g.satirlar.map((x) => x.onerilen), g.satirlar.map((x) => x.miktar), g.satirlar.map((x) => x.konumId)]);
  return id;
}

const GERI_ALINMAMIS = (alma: string): string => `NOT EXISTS (SELECT 1 FROM smartes_devreye_alma_geri_alma ga WHERE ga.devreye_alma_id = ${alma})`;
// Adım ve malzeme başına karara bağlanmış hammadde adedi: düşülen de "düşme" denen de. Önerilenden çok yazılan pay (hurda) sayılmaz. Geri
// alınan devreye alma hiçbir adedi karara bağlamaz.
export async function kapananGirdiler(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; malzemeId: number; adet: number }[]> {
  if (isEmriIdleri.length === 0) return [];
  return db.sorgu(
    `SELECT is_emri_id AS "isEmriId", malzeme_id AS "malzemeId", sum(LEAST(adet, COALESCE(onerilen, adet)))::int AS adet
       FROM smartes_devreye_alma_satiri s WHERE tur = 'girdi' AND is_emri_id = ANY($1::int[]) AND ${GERI_ALINMAMIS('s.devreye_alma_id')} GROUP BY 1, 2`, [[...isEmriIdleri]]);
}
// "düşme" denen hammadde adedi: stokta hareketi yoktur.
export async function dusulmeyenGirdiler(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; malzemeId: number; adet: number }[]> {
  if (isEmriIdleri.length === 0) return [];
  return db.sorgu(
    `SELECT s.is_emri_id AS "isEmriId", s.malzeme_id AS "malzemeId", sum(LEAST(s.adet, COALESCE(s.onerilen, s.adet)))::int AS adet
       FROM smartes_devreye_alma_satiri s JOIN smartes_devreye_alma a ON a.id = s.devreye_alma_id
      WHERE s.tur = 'girdi' AND a.hammadde = 'dusme' AND s.is_emri_id = ANY($1::int[]) AND ${GERI_ALINMAMIS('a.id')} GROUP BY 1, 2`, [[...isEmriIdleri]]);
}
// Emrin karara bağlanmış bitmiş parçası: depoya giren de "girme" denen de.
export const kapananBitmis = async (db: Db, uretimEmriId: number): Promise<number> => (await db.tek<{ adet: number }>(
  `SELECT COALESCE(sum(s.adet), 0)::int AS adet FROM smartes_devreye_alma a JOIN smartes_devreye_alma_satiri s ON s.devreye_alma_id = a.id AND s.tur = 'bitmis'
    WHERE a.uretim_emri_id = $1 AND ${GERI_ALINMAMIS('a.id')}`, [uretimEmriId]))!.adet;

// "girme" denen bitmiş parça, emir başına: depoya bu emrin üretim girişi olarak girmeyecek adet. Olmayan emir haritada yoktur.
export async function girmeyenBitmisler(db: Db, emirIdleri: readonly number[]): Promise<Map<number, number>> {
  if (emirIdleri.length === 0) return new Map();
  return new Map((await db.sorgu<{ emir: number; adet: number }>(
    `SELECT a.uretim_emri_id AS emir, sum(s.adet)::int AS adet FROM smartes_devreye_alma a JOIN smartes_devreye_alma_satiri s ON s.devreye_alma_id = a.id AND s.tur = 'bitmis'
      WHERE a.uretim_emri_id = ANY($1::int[]) AND a.bitmis_karari = 'girme' AND ${GERI_ALINMAMIS('a.id')} GROUP BY 1`, [[...emirIdleri]])).map((x) => [x.emir, x.adet]));
}

// Emrin geri alınmamış son devreye alması.
export async function sonDevreyeAlmalar(db: Db, emirIdleri: readonly number[]): Promise<Map<number, { kalan: boolean; gecmisAdet: number; bitmisSoruldu: boolean }>> {
  if (emirIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ emir: number; kalan: boolean; gecmisAdet: number; bitmisSoruldu: boolean }>(
    `SELECT DISTINCT ON (a.uretim_emri_id) a.uretim_emri_id AS emir, a.kalan, a.gecmis_adet AS "gecmisAdet", a.bitmis_soruldu AS "bitmisSoruldu" FROM smartes_devreye_alma a
      WHERE a.uretim_emri_id = ANY($1::int[]) AND ${GERI_ALINMAMIS('a.id')} ORDER BY a.uretim_emri_id, a.id DESC`, [[...emirIdleri]]);
  return new Map(r.map(({ emir, ...x }) => [emir, x]));
}

export const devreyeGeriAlmaYaz = (db: Db, g: { devreyeAlmaId: number; kisiId: number; gerekce: string }): Promise<unknown> =>
  db.sorgu('INSERT INTO smartes_devreye_alma_geri_alma (devreye_alma_id, geri_alan_kisi_id, gerekce) VALUES ($1, $2, $3)', [g.devreyeAlmaId, g.kisiId, g.gerekce]);

// ---- İkinci kişi onayı isteği ------------------------------------------------------------------------------------------------------
export interface BekleyenIstek {
  id: number; zaman: string; hazirlayanId: number; gerekce: string; farklar: string; girdiler: string; onler: string; bitmis: string;
  hammadde: DevreyeHammadde | null; bitmisKarari: DevreyeBitmisKarari | null; satirOzeti: string;
}
// kilitli: karar verilirken satır kilitlenir; aynı anda gelen ikinci karar ilkinin sonucunu görür.
export const bekleyenIstek = async (db: Db, uretimEmriId: number, kilitli = false): Promise<BekleyenIstek | null> => (await db.tek<BekleyenIstek>(
  `SELECT id, ${zamanMetni('zaman')} AS zaman, hazirlayan_kisi_id AS "hazirlayanId", gerekce, farklar, girdiler, onler, bitmis, hammadde, bitmis_karari AS "bitmisKarari", satir_ozeti AS "satirOzeti"
     FROM smartes_devreye_alma_istegi WHERE uretim_emri_id = $1 AND durum = 'bekliyor' ${kilitli ? 'FOR UPDATE' : ''}`, [uretimEmriId])) ?? null;
export async function bekleyenIstekler(db: Db, emirIdleri: readonly number[]): Promise<Set<number>> {
  if (emirIdleri.length === 0) return new Set();
  return new Set((await db.sorgu<{ emir: number }>(`SELECT uretim_emri_id AS emir FROM smartes_devreye_alma_istegi WHERE uretim_emri_id = ANY($1::int[]) AND durum = 'bekliyor'`, [[...emirIdleri]])).map((x) => x.emir));
}
export const devreyeIstegiYaz = async (db: Db, g: Omit<BekleyenIstek, 'id' | 'zaman' | 'hazirlayanId'> & { uretimEmriId: number; kisiId: number }): Promise<number> => (await db.tek<{ id: number }>(
  `INSERT INTO smartes_devreye_alma_istegi (uretim_emri_id, hazirlayan_kisi_id, gerekce, farklar, girdiler, onler, bitmis, hammadde, bitmis_karari, satir_ozeti)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
  [g.uretimEmriId, g.kisiId, g.gerekce, g.farklar, g.girdiler, g.onler, g.bitmis, g.hammadde, g.bitmisKarari, g.satirOzeti]))!.id;
export const devreyeIstegiKapat = (
  db: Db, g: { id: number; durum: 'onaylandi' | 'reddedildi' | 'geri_cekildi'; kisiId: number; not: string | null; devreyeAlmaId: number | null },
): Promise<unknown> => db.sorgu(
  "UPDATE smartes_devreye_alma_istegi SET durum = $2, karar_kisi_id = $3, karar_zamani = now(), karar_notu = $4, devreye_alma_id = $5 WHERE id = $1 AND durum = 'bekliyor'",
  [g.id, g.durum, g.kisiId, g.not, g.devreyeAlmaId]);
// Son istek reddedildiyse ve ardından devreye alma yazılmadıysa nedeni.
export const sonRet = async (db: Db, uretimEmriId: number): Promise<{ zaman: string; kisiId: number; neden: string } | null> => (await db.tek<{ zaman: string; kisiId: number; neden: string }>(
  `SELECT ${zamanMetni('i.karar_zamani')} AS zaman, i.karar_kisi_id AS "kisiId", i.karar_notu AS neden FROM smartes_devreye_alma_istegi i
    WHERE i.id = (SELECT max(x.id) FROM smartes_devreye_alma_istegi x WHERE x.uretim_emri_id = $1) AND i.durum = 'reddedildi'
      AND NOT EXISTS (SELECT 1 FROM smartes_devreye_alma a WHERE a.uretim_emri_id = $1 AND a.zaman > i.karar_zamani)`, [uretimEmriId])) ?? null;

// hazirlayanId: ikinci kişi onayıyla yazıldıysa isteği hazırlayan; kisiId onaylayandır.
export interface DevreyeKaydiHam {
  id: number; zaman: string; kisiId: number; hazirlayanId: number | null; gerekce: string; hammadde: DevreyeHammadde | null; bitmisKarari: DevreyeBitmisKarari | null;
  geriAlma: { zaman: string; kisiId: number; gerekce: string } | null; satirlar: DevreyeSatiri[];
}
export async function devreyeKayitlari(db: Db, uretimEmriId: number): Promise<DevreyeKaydiHam[]> {
  const kayitlar = await db.sorgu<Omit<DevreyeKaydiHam, 'satirlar'>>(
    `SELECT a.id, ${zamanMetni('a.zaman')} AS zaman, a.yazan_kisi_id AS "kisiId", i.hazirlayan_kisi_id AS "hazirlayanId", a.gerekce, a.hammadde, a.bitmis_karari AS "bitmisKarari",
            CASE WHEN g.id IS NOT NULL THEN json_build_object('zaman', ${zamanMetni('g.zaman')}, 'kisiId', g.geri_alan_kisi_id, 'gerekce', g.gerekce) END AS "geriAlma"
       FROM smartes_devreye_alma a LEFT JOIN smartes_devreye_alma_geri_alma g ON g.devreye_alma_id = a.id LEFT JOIN smartes_devreye_alma_istegi i ON i.devreye_alma_id = a.id
      WHERE a.uretim_emri_id = $1 ORDER BY a.id DESC`, [uretimEmriId]);
  if (kayitlar.length === 0) return [];
  const satirlar = await db.sorgu<DevreyeSatiri & { almaId: number }>(
    `SELECT devreye_alma_id AS "almaId", tur, is_emri_id AS "isEmriId", malzeme_id AS "malzemeId", onceki_op_no AS "oncekiOpNo", adet, onerilen, miktar::text AS miktar, konum_id AS "konumId"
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
