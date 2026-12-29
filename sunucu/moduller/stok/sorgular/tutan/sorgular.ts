import type { Db } from '#cekirdek/db.ts';
import type { Hukum, Tutan, TutanTuru } from '../../tutan-kurallar.ts';

// 5563: tutulan parçanın kaydı (gölge). Bu tabloları yalnız bu dosya okur ve yazar; hiçbir liste, ekran ve sınır onları okumaz.
export interface TutanOlayi { olay: 'tut' | 'birak' | 'kapanis'; tur: TutanTuru; kayit: string; hareketId: number | null; hukum: Hukum | null }
export interface IslenecekHareket {
  id: number; kaynakKonumId: number | null; hedefKonumId: number | null; partiId: number | null; hedefPartiId: number | null; kaynakStatuId: number | null; hedefStatuId: number | null;
  kaynakKalite: string | null; hedefKalite: string | null; miktar: string; isEmriId: number | null;
}
export interface DilimHam {
  id: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string; miktar: string; isEmriId: number | null; bilinmiyor: boolean; tutanlar: Tutan[];
}

// Hareketin kalitesinden okunur: kırmızıya giren tutma, kırmızıdan çıkan bırakmadır; kırmızı kalan taşıma olay değildir.
export const hareketOlayiYaz = (db: Db, o: { tur: TutanTuru; kayit: string; hareketId: number; kisiId: number | null; tutulan: readonly string[] }): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_tutan_olayi (olay, tur, kayit, hareket_id, kisi_id)
   SELECT CASE WHEN h.hedef_kalite_durumu = ANY($5::text[]) AND h.kaynak_kalite_durumu IS DISTINCT FROM h.hedef_kalite_durumu THEN 'tut' ELSE 'birak' END, $1, $2, h.id, $4
     FROM stok_hareketi h
    WHERE h.id = $3 AND h.kaynak_kalite_durumu IS DISTINCT FROM h.hedef_kalite_durumu
      AND (h.hedef_kalite_durumu = ANY($5::text[]) OR h.kaynak_kalite_durumu = ANY($5::text[]))
   ON CONFLICT DO NOTHING`, [o.tur, o.kayit, o.hareketId, o.kisiId, o.tutulan]);
export const kapanisOlayiYaz = (db: Db, o: { tur: TutanTuru; kayit: string; hukum: Hukum; kisiId: number | null }): Promise<unknown> =>
  db.sorgu("INSERT INTO stok_tutan_olayi (olay, tur, kayit, hukum, kisi_id) VALUES ('kapanis', $1, $2, $3, $4)", [o.tur, o.kayit, o.hukum, o.kisiId]);
export const donusumYaz = (db: Db, d: { cikisHareketId: number; girisHareketId: number; miktar: string }): Promise<unknown> => db.sorgu(
  'INSERT INTO stok_tutan_donusum (cikis_hareket_id, giris_hareket_id, miktar) VALUES ($1, $2, $3) ON CONFLICT ON CONSTRAINT stok_tutan_donusum_tek DO NOTHING',
  [d.cikisHareketId, d.girisHareketId, d.miktar]);

// İşlemi malzeme başına sıraya koyar; beklemez. Alınamadıysa bu tur atlanır.
export const malzemeyiDene = async (db: Db, malzemeId: number): Promise<boolean> =>
  (await db.tek<{ a: boolean }>("SELECT pg_try_advisory_xact_lock(hashtext('stok_tutan'), $1) AS a", [malzemeId]))!.a;
// Kaydın başladığı hareket: ilk tutmanın ya da dönüşümle gelen ilk girişin hareketi. Yoksa malzemede tutulan parça hiç olmamıştır.
export async function baslangic(db: Db, malzemeId: number): Promise<number | null> {
  const b = await db.tek<{ id: string | null }>(
    `SELECT LEAST((SELECT ilk_hareket_id FROM stok_tutan_baslangic WHERE malzeme_id = $1),
                  (SELECT min(o.hareket_id) FROM stok_tutan_olayi o JOIN stok_hareketi h ON h.id = o.hareket_id WHERE h.malzeme_id = $1 AND o.olay = 'tut'),
                  (SELECT min(t.giris_hareket_id) FROM stok_tutan_tasinan t JOIN stok_hareketi h ON h.id = t.giris_hareket_id WHERE h.malzeme_id = $1))::text AS id`, [malzemeId]);
  if (b?.id == null) return null;
  await db.sorgu(
    `INSERT INTO stok_tutan_baslangic (malzeme_id, ilk_hareket_id) VALUES ($1, $2)
     ON CONFLICT (malzeme_id) DO UPDATE SET ilk_hareket_id = LEAST(stok_tutan_baslangic.ilk_hareket_id, EXCLUDED.ilk_hareket_id)`, [malzemeId, b.id]);
  return Number(b.id);
}
export const islenmemisHareketler = (db: Db, malzemeId: number, ilkHareketId: number): Promise<IslenecekHareket[]> => db.sorgu(
  `SELECT h.id::int AS id, h.kaynak_konum_id AS "kaynakKonumId", h.hedef_konum_id AS "hedefKonumId", h.parti_id::int AS "partiId", h.hedef_parti_id::int AS "hedefPartiId",
          h.kaynak_statu_id AS "kaynakStatuId", h.hedef_statu_id AS "hedefStatuId", h.kaynak_kalite_durumu AS "kaynakKalite", h.hedef_kalite_durumu AS "hedefKalite",
          h.miktar::text AS miktar, h.is_emri_id AS "isEmriId"
     FROM stok_hareketi h
    WHERE h.malzeme_id = $1 AND h.id >= $2 AND NOT EXISTS (SELECT 1 FROM stok_tutan_islenen i WHERE i.hareket_id = h.id)
    ORDER BY h.id`, [malzemeId, ilkHareketId]);
export const hareketOlaylari = (db: Db, hareketIdler: readonly number[]): Promise<(TutanOlayi & { hareketId: number })[]> => db.sorgu(
  `SELECT olay, tur, kayit, hareket_id::int AS "hareketId", hukum FROM stok_tutan_olayi WHERE hareket_id = ANY($1::bigint[]) ORDER BY id`, [[...hareketIdler]]);
// Açık tutanı olan kayıtların son olayı kapanışsa hükmü döner: kayıt yeniden açılıp yeniden tuttuysa son olayı tutmadır, kapanış uygulanmaz.
export const sonKapanislar = (db: Db, malzemeId: number): Promise<{ tur: TutanTuru; kayit: string; hukum: Hukum }[]> => db.sorgu(
  `SELECT x.tur, x.kayit, x.hukum FROM (
     SELECT DISTINCT ON (o.tur, o.kayit) o.tur, o.kayit, o.olay, o.hukum FROM stok_tutan_olayi o
      WHERE o.olay IN ('tut', 'kapanis')
        AND EXISTS (SELECT 1 FROM stok_tutan_dilim d JOIN stok_tutan_dilim_tutani t ON t.dilim_id = d.id
                     WHERE d.malzeme_id = $1 AND t.tur = o.tur AND t.kayit = o.kayit AND t.kapanis IS NULL)
      ORDER BY o.tur, o.kayit, o.id DESC) x
    WHERE x.olay = 'kapanis'`, [malzemeId]);
export const donusumler = (db: Db, hareketIdler: readonly number[]): Promise<{ cikisHareketId: number; girisHareketId: number; miktar: string }[]> => db.sorgu(
  `SELECT cikis_hareket_id::int AS "cikisHareketId", giris_hareket_id::int AS "girisHareketId", miktar::text AS miktar
     FROM stok_tutan_donusum WHERE cikis_hareket_id = ANY($1::bigint[]) ORDER BY id`, [[...hareketIdler]]);
export const bekleyenTasinanlar = (db: Db, girisHareketIdler: readonly number[]): Promise<{ id: number; cikisHareketId: number; girisHareketId: number; miktar: string; cikisMiktari: string; bilinmiyor: boolean; tutanlar: Tutan[] }[]> => db.sorgu(
  `SELECT id::int AS id, cikis_hareket_id::int AS "cikisHareketId", giris_hareket_id::int AS "girisHareketId", miktar::text AS miktar, cikis_miktari::text AS "cikisMiktari", bilinmiyor, tutanlar
     FROM stok_tutan_tasinan WHERE giris_hareket_id = ANY($1::bigint[]) AND NOT islendi ORDER BY id`, [[...girisHareketIdler]]);
export const tasinanYaz = (db: Db, t: { cikisHareketId: number; girisHareketId: number; miktar: string; cikisMiktari: string; bilinmiyor: boolean; tutanlar: readonly Tutan[] }): Promise<unknown> => db.sorgu(
  'INSERT INTO stok_tutan_tasinan (cikis_hareket_id, giris_hareket_id, miktar, cikis_miktari, bilinmiyor, tutanlar) VALUES ($1, $2, $3, $4, $5, $6::jsonb)',
  [t.cikisHareketId, t.girisHareketId, t.miktar, t.cikisMiktari, t.bilinmiyor, JSON.stringify(t.tutanlar)]);
export const tasinanlariIsaretle = (db: Db, idler: readonly number[]): Promise<unknown> =>
  db.sorgu('UPDATE stok_tutan_tasinan SET islendi = true WHERE id = ANY($1::bigint[])', [[...idler]]);
export const hareketIslendiMi = async (db: Db, hareketId: number): Promise<{ malzemeId: number; islendi: boolean } | null> => db.tek(
  `SELECT h.malzeme_id AS "malzemeId", EXISTS (SELECT 1 FROM stok_tutan_islenen i WHERE i.hareket_id = h.id) AS islendi FROM stok_hareketi h WHERE h.id = $1`, [hareketId]);
export const hedefYeri = (db: Db, hareketId: number): Promise<{ malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string } | null> => db.tek(
  `SELECT malzeme_id AS "malzemeId", hedef_konum_id AS "konumId", COALESCE(hedef_parti_id, parti_id)::int AS "partiId", hedef_statu_id AS "statuId", COALESCE(hedef_kalite_durumu, 'serbest') AS "kaliteDurumu"
     FROM stok_hareketi WHERE id = $1 AND hedef_konum_id IS NOT NULL`, [hareketId]);

export const dilimler = (db: Db, malzemeId: number): Promise<DilimHam[]> => db.sorgu(
  `SELECT d.id::int AS id, d.konum_id AS "konumId", d.parti_id::int AS "partiId", d.statu_id AS "statuId", d.kalite_durumu AS "kaliteDurumu", d.miktar::text AS miktar,
          d.is_emri_id AS "isEmriId", d.bilinmiyor,
          COALESCE((SELECT json_agg(json_build_object('tur', t.tur, 'kayit', t.kayit, 'hukum', t.hukum, 'kaldirildi', t.kaldirildi) ORDER BY t.id)
                      FROM stok_tutan_dilim_tutani t WHERE t.dilim_id = d.id), '[]'::json) AS tutanlar
     FROM stok_tutan_dilim d WHERE d.malzeme_id = $1 ORDER BY d.id`, [malzemeId]);
// Malzemenin dilimleri bütün olarak yeniden yazılır: dilim sayısı azdır, işleme sırası tek işlemdedir (malzemeyiDene).
export async function dilimleriYaz(
  db: Db, malzemeId: number,
  yeni: readonly { konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string; miktar: string; isEmriId: number | null; bilinmiyor: boolean; tutanlar: readonly Tutan[] }[],
): Promise<void> {
  await db.sorgu('DELETE FROM stok_tutan_dilim WHERE malzeme_id = $1', [malzemeId]);
  for (const d of yeni) {
    const { id } = (await db.tek<{ id: number }>(
      `INSERT INTO stok_tutan_dilim (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, is_emri_id, bilinmiyor) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id::int AS id`,
      [malzemeId, d.konumId, d.partiId, d.statuId, d.kaliteDurumu, d.miktar, d.isEmriId, d.bilinmiyor]))!;
    for (const t of d.tutanlar) {
      await db.sorgu(
        `INSERT INTO stok_tutan_dilim_tutani (dilim_id, tur, kayit, kapanis, hukum, kaldirildi) VALUES ($1, $2, $3, CASE WHEN $4::text IS NULL THEN NULL ELSE clock_timestamp() END, $4, $5)`,
        [id, t.tur, t.kayit, t.hukum, t.kaldirildi]);
    }
  }
}
export const islendiYaz = (db: Db, malzemeId: number, hareketIdler: readonly number[]): Promise<unknown> => db.sorgu(
  'INSERT INTO stok_tutan_islenen (hareket_id, malzeme_id) SELECT x, $1 FROM unnest($2::bigint[]) AS x ON CONFLICT DO NOTHING', [malzemeId, [...hareketIdler]]);
export const baslangicYaz = (db: Db, malzemeId: number, hareketId: number): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_tutan_baslangic (malzeme_id, ilk_hareket_id) VALUES ($1, $2)
   ON CONFLICT (malzeme_id) DO UPDATE SET ilk_hareket_id = LEAST(stok_tutan_baslangic.ilk_hareket_id, EXCLUDED.ilk_hareket_id)`, [malzemeId, hareketId]);
