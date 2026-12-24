import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { BUTCE_KALEMLERI } from '#paylasilan/sozlesme/finans.ts';
import type { YilButcesiKalemi, YilButcesiOlayi, YilButcesiTuru } from '#paylasilan/sozlesme/yil-butcesi.ts';
import type { ButceHucresi, EskiButceSatiri } from './kurallar.ts';

export interface ButceSatiri { id: number; yil: number; surumNo: number; surum: number; hazirlayanId: number; olusturma: string; tur: YilButcesiTuru; oncekiId: number | null; baslangicAyi: number | null }
const SECIM = `b.id, yil, surum_no AS "surumNo", surum, hazirlayan_id AS "hazirlayanId", ${zamanMetni('olusturma')} AS olusturma, tur, onceki_id AS "oncekiId", baslangic_ayi AS "baslangicAyi"`;
export const yilinSurumleri = (db: Db, yil: number) => db.sorgu<ButceSatiri & { sonOlay: YilButcesiOlayi | null; sonOlayId: number | null }>(
  `SELECT ${SECIM}, s.islem AS "sonOlay", s.id AS "sonOlayId"
     FROM finans_yil_butcesi b LEFT JOIN LATERAL (SELECT o.id, o.islem FROM finans_yil_butcesi_olayi o WHERE o.butce_id = b.id ORDER BY o.id DESC LIMIT 1) s ON true
    WHERE yil = $1 ORDER BY surum_no DESC`, [yil]);
export const butceKilitle = (db: Db, id: number) => db.tek<ButceSatiri>(`SELECT ${SECIM} FROM finans_yil_butcesi b WHERE id = $1 FOR UPDATE`, [id]);
export interface SurumBasi { tur: YilButcesiTuru; oncekiId: number; baslangicAyi: number }
export const butceAc = (db: Db, yil: number, surumNo: number, kisi: number, d: SurumBasi | null) => db.tek<{ id: number; surum: number }>(
  "INSERT INTO finans_yil_butcesi (yil, surum_no, hazirlayan_id, tur, onceki_id, baslangic_ayi) VALUES ($1, $2, $3, coalesce($4, 'ilk'), $5, $6) RETURNING id, surum",
  [yil, surumNo, kisi, d?.tur ?? null, d?.oncekiId ?? null, d?.baslangicAyi ?? null]);
// Tutarı giren kişi kopyada da kalır: onaylayanın ayrı kişi olması sürüm değişince düşmez.
export const hucreleriKopyala = (db: Db, kaynakId: number, hedefId: number, ilkAy = 1, sonAy = 12) => db.sorgu(
  `INSERT INTO finans_yil_butcesi_satiri (butce_id, birim_no, kalem, ay, tutar, yazan_id)
   SELECT $2, birim_no, kalem, ay, tutar, yazan_id FROM finans_yil_butcesi_satiri WHERE butce_id = $1 AND ay BETWEEN $3 AND $4
   ON CONFLICT ON CONSTRAINT finans_yil_butcesi_satiri_tekil DO UPDATE SET tutar = EXCLUDED.tutar, yazan_id = EXCLUDED.yazan_id`, [kaynakId, hedefId, ilkAy, sonAy]);
export const yazanlariKopyala = (db: Db, kaynakId: number, hedefId: number) => db.sorgu(
  'INSERT INTO finans_yil_butcesi_yazani (butce_id, kisi_id) SELECT $2, kisi_id FROM finans_yil_butcesi_yazani WHERE butce_id = $1 ON CONFLICT DO NOTHING', [kaynakId, hedefId]);
export const yazanEkle = (db: Db, id: number, kisi: number) => db.sorgu(
  'INSERT INTO finans_yil_butcesi_yazani (butce_id, kisi_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, kisi]);
export const baslangicYaz = (db: Db, id: number, ay: number) => db.sorgu('UPDATE finans_yil_butcesi SET baslangic_ayi = $2 WHERE id = $1', [id, ay]);
// Önceki sürümde satırı olmayan hücreler silinir; olanlar `hucreleriKopyala` ile döner.
export const fazlaHucreleriSil = (db: Db, id: number, oncekiId: number, ilkAy: number, sonAy: number) => db.sorgu(
  `DELETE FROM finans_yil_butcesi_satiri s WHERE s.butce_id = $1 AND s.ay BETWEEN $3 AND $4
     AND NOT EXISTS (SELECT 1 FROM finans_yil_butcesi_satiri e WHERE e.butce_id = $2 AND e.birim_no IS NOT DISTINCT FROM s.birim_no AND e.kalem = s.kalem AND e.ay = s.ay)`, [id, oncekiId, ilkAy, sonAy]);
export const surumArtir = (db: Db, id: number, surum: number) => db.tek<{ id: number; surum: number }>(
  'UPDATE finans_yil_butcesi SET surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id, surum', [id, surum]);

export interface OlaySatiri { islem: YilButcesiOlayi; kisiId: number; zaman: string; neden: string | null }
export const olaylar = (db: Db, id: number) => db.sorgu<OlaySatiri>(
  `SELECT islem, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman, neden FROM finans_yil_butcesi_olayi WHERE butce_id = $1 ORDER BY id DESC`, [id]);
export const sonOlay = async (db: Db, id: number) => (await db.tek<{ islem: YilButcesiOlayi }>(
  'SELECT islem FROM finans_yil_butcesi_olayi WHERE butce_id = $1 ORDER BY id DESC LIMIT 1', [id]))?.islem ?? null;
export const olayYaz = (db: Db, id: number, islem: YilButcesiOlayi, kisi: number, neden: string | null) => db.sorgu(
  'INSERT INTO finans_yil_butcesi_olayi (butce_id, islem, kisi_id, neden) VALUES ($1, $2, $3, $4)', [id, islem, kisi, neden]);

export interface HucreSatiri { birimNo: number | null; kalem: YilButcesiKalemi; ay: number; tutar: string }
export const hucreler = (db: Db, id: number) => db.sorgu<HucreSatiri>(
  'SELECT birim_no AS "birimNo", kalem, ay, tutar::text AS tutar FROM finans_yil_butcesi_satiri WHERE butce_id = $1 ORDER BY birim_no NULLS FIRST, kalem, ay', [id]);
const dizi = (h: readonly { kalem: string; ay: number }[]) => [h.map((x) => x.kalem), h.map((x) => x.ay)];
export const hucreleriYaz = (db: Db, id: number, birimNo: number | null, h: readonly ButceHucresi[], kisi: number) => db.sorgu(
  `INSERT INTO finans_yil_butcesi_satiri (butce_id, birim_no, kalem, ay, tutar, yazan_id)
   SELECT $1, $2, x.kalem, x.ay, x.tutar, $6 FROM unnest($3::text[], $4::smallint[], $5::numeric[]) AS x (kalem, ay, tutar)
   ON CONFLICT ON CONSTRAINT finans_yil_butcesi_satiri_tekil DO UPDATE SET tutar = EXCLUDED.tutar, yazan_id = EXCLUDED.yazan_id`,
  [id, birimNo, ...dizi(h), h.map((x) => x.tutar), kisi]);
export const hucreleriSil = (db: Db, id: number, birimNo: number | null, h: readonly { kalem: string; ay: number }[]) => db.sorgu(
  `DELETE FROM finans_yil_butcesi_satiri s USING unnest($3::text[], $4::smallint[]) AS x (kalem, ay)
    WHERE s.butce_id = $1 AND s.birim_no IS NOT DISTINCT FROM $2::int AND s.kalem = x.kalem AND s.ay = x.ay RETURNING s.id`, [id, birimNo, ...dizi(h)]);

// Geçerli sürüm: onayı geri alınmamış en yeni onaylı sürüm.
export const onayliYillar = (db: Db) => db.sorgu<{ id: number; yil: number; surumNo: number; onay: string }>(
  `SELECT DISTINCT ON (b.yil) b.id, b.yil, b.surum_no AS "surumNo", ${zamanMetni('o.zaman')} AS onay
     FROM finans_yil_butcesi b
     JOIN LATERAL (SELECT islem, zaman FROM finans_yil_butcesi_olayi WHERE butce_id = b.id ORDER BY id DESC LIMIT 1) o ON o.islem = 'onayla'
    ORDER BY b.yil, b.surum_no DESC`);
export const sirketToplamlari = (db: Db, idler: readonly number[]) => db.sorgu<{ butceId: number; kalem: YilButcesiKalemi; ay: number; tutar: string }>(
  `SELECT butce_id AS "butceId", kalem, ay, sum(tutar)::text AS tutar FROM finans_yil_butcesi_satiri WHERE butce_id = ANY($1::int[]) GROUP BY butce_id, kalem, ay ORDER BY butce_id, kalem, ay`, [idler]);

// Birim boşsa "Şirket geneli"dir. Hiç satırı olmayan birim dönmez: girilmemiş bütçe sıfır değildir.
export const birimToplamlari = (db: Db, id: number, kalemler: readonly YilButcesiKalemi[]) => db.sorgu<{ birimNo: number | null; tutar: string }>(
  `SELECT birim_no AS "birimNo", sum(tutar)::text AS tutar FROM finans_yil_butcesi_satiri WHERE butce_id = $1 AND kalem = ANY($2::text[]) GROUP BY birim_no ORDER BY birim_no NULLS FIRST`, [id, kalemler]);

export const eskiButce = (db: Db) => db.sorgu<EskiButceSatiri & { kategori: (typeof BUTCE_KALEMLERI)[number] }>(
  `SELECT kategori, baslangic_ayi::text AS "baslangicAyi", aylik_tutar::text AS "aylikTutar" FROM finans_butce ORDER BY kategori, baslangic_ayi`);
