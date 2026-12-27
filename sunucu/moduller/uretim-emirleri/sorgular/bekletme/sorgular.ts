import type { Db } from '#cekirdek/db.ts';
import type { BeklemeNedeni } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { KararZinciri } from '../../karar-bekleyen-kurallar.ts';
import { ISO } from '../ortak/sorgular.ts';

export interface BekletmeYazisi { uretimEmriId: number; olay: 'beklet' | 'devam'; neden: Exclude<BeklemeNedeni, 'degisiklik'> | null; not: string | null; kisiId: number; an: string }
export function bekletmeOlayiEkle(db: Db, y: BekletmeYazisi): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO uretim_emirleri_bekletme (uretim_emri_id, olay, neden, not_metni, kisi_id, zaman) VALUES ($1, $2, $3, $4, $5, $6::timestamptz)`,
    [y.uretimEmriId, y.olay, y.neden, y.not, y.kisiId, y.an],
  );
}

export interface BekletmeSatiri { uretimEmriId: number; neden: BeklemeNedeni; not: string | null; kisiId: number; zaman: string }
// Emir başına son olay 'beklet' ise emir beklemededir; 'devam' ya da olay yoksa değildir.
export async function aktifBekletmeler(db: Db, emirIdleri: readonly number[]): Promise<BekletmeSatiri[]> {
  if (emirIdleri.length === 0) return [];
  const satirlar = await db.sorgu<BekletmeSatiri & { olay: string }>(
    `SELECT DISTINCT ON (uretim_emri_id) uretim_emri_id AS "uretimEmriId", olay, neden, not_metni AS "not", kisi_id AS "kisiId", ${ISO('zaman')} AS zaman
       FROM uretim_emirleri_bekletme WHERE uretim_emri_id = ANY($1::int[])
      ORDER BY uretim_emri_id, id DESC`,
    [[...emirIdleri]],
  );
  return satirlar.filter((s) => s.olay === 'beklet').map(({ olay: _o, ...s }) => s);
}

// 5041: değişiklik emri kararı bekleyebilecek açık emirler (kararZincirleri'nin aldığı emirler, üst kayıt dışında: o üretmez).
export function kararBekleyebilenEmirler(db: Db): Promise<{ id: number; emirNo: string }[]> {
  return db.sorgu<{ id: number; emirNo: string }>(
    `SELECT id, emir_no AS "emirNo" FROM uretim_emri WHERE durum IN ('planli', 'basladi') AND malzeme_no IS NOT NULL AND NOT ust_kayit ORDER BY id`);
}

// 4943: açık emir, bölündüğü aynı parçalı üst emirler ve ona katılmış kollar (kolun kolu da); basladi: o emrin adımı başlamış mı.
// Malzemesiz emir değişiklik emrine girmez, gelmez. adet: katılan kolun üste getirdiği sağlam (birlesenGelen'in ölçüsü), adım bitirmediyse adedi.
export function kararZincirleri(db: Db, emirIdleri: readonly number[]): Promise<KararZinciri[]> {
  return db.sorgu<KararZinciri>(
    `WITH RECURSIVE acik(id) AS (
       SELECT id FROM uretim_emri WHERE id = ANY($1::int[]) AND durum IN ('planli', 'basladi') AND malzeme_no IS NOT NULL
     ), yol(emir_id, id, derinlik) AS (
       SELECT id, id, 0 FROM acik
       UNION ALL
       SELECT y.emir_id, u.id, y.derinlik + 1 FROM yol y JOIN uretim_emri e ON e.id = y.id JOIN uretim_emri u ON u.id = e.ust_emir_id
        WHERE u.malzeme_no IS NOT DISTINCT FROM e.malzeme_no AND y.derinlik < 20
     ), katilan(emir_id, id, derinlik, hedef_id) AS (
       SELECT id, id, 0, NULL::int FROM acik
       UNION ALL
       SELECT k.emir_id, e.id, k.derinlik + 1, k.id FROM katilan k JOIN uretim_emri e ON e.birlestigi_emir_id = k.id WHERE k.derinlik < 20
     )
     SELECT x.emir_id AS "emirId", x.id AS "kaynakId", x.derinlik, x.katilan, x.hedef_id AS "hedefId",
            coalesce((SELECT i.saglam_adet FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.durum = 'tamam' ORDER BY i.sira DESC LIMIT 1), e.adet) AS adet,
            (e.baslama IS NOT NULL OR EXISTS (
              SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.baslama IS NOT NULL)) AS basladi
       FROM (SELECT emir_id, id, derinlik, false AS katilan, NULL::int AS hedef_id FROM yol
             UNION ALL SELECT emir_id, id, derinlik, true, hedef_id FROM katilan WHERE derinlik > 0) x
       JOIN uretim_emri e ON e.id = x.id
      ORDER BY x.emir_id, x.katilan, x.derinlik, x.id`,
    [[...emirIdleri]],
  );
}

export interface BekletmeOlaySatiri { id: number; olay: 'beklet' | 'devam'; neden: BeklemeNedeni | null; not: string | null; kisiId: number; zaman: string }
export function bekletmeOlaylari(db: Db, emirId: number): Promise<BekletmeOlaySatiri[]> {
  return db.sorgu<BekletmeOlaySatiri>(
    `SELECT id, olay, neden, not_metni AS "not", kisi_id AS "kisiId", ${ISO('zaman')} AS zaman
       FROM uretim_emirleri_bekletme WHERE uretim_emri_id = $1 ORDER BY id`,
    [emirId],
  );
}

// Kademeli uyarı okuyucusu (3416-1 a): şu an beklemedeki açık emirlerin bütün bekletme olayları, emir ve olay sırasıyla. Yeniden
// bekletme zinciri olaylardan kurulur; yalnız son olayı 'beklet' olan emir gelir. Üst kayıt (4282) üretmez, uyarısı da gelmez.
export interface AcikBekletmeOlayi extends BekletmeOlaySatiri { uretimEmriId: number; emirNo: string }
export function acikBekletmeOlaylari(db: Db, emirIdleri: readonly number[] | null = null): Promise<AcikBekletmeOlayi[]> {
  return db.sorgu<AcikBekletmeOlayi>(
    `SELECT b.uretim_emri_id AS "uretimEmriId", e.emir_no AS "emirNo", b.id, b.olay, b.neden, b.not_metni AS "not", b.kisi_id AS "kisiId",
            ${ISO('b.zaman')} AS zaman
       FROM uretim_emirleri_bekletme b JOIN uretim_emri e ON e.id = b.uretim_emri_id
      WHERE e.durum IN ('planli', 'basladi') AND NOT e.ust_kayit AND ($1::int[] IS NULL OR b.uretim_emri_id = ANY($1::int[]))
        AND b.uretim_emri_id IN (
          SELECT s.uretim_emri_id FROM (
            SELECT DISTINCT ON (uretim_emri_id) uretim_emri_id, olay FROM uretim_emirleri_bekletme
             WHERE $1::int[] IS NULL OR uretim_emri_id = ANY($1::int[]) ORDER BY uretim_emri_id, id DESC
          ) s WHERE s.olay = 'beklet')
      ORDER BY b.uretim_emri_id, b.id`,
    [emirIdleri === null ? null : [...emirIdleri]],
  );
}
