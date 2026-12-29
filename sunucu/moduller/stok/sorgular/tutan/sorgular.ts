import type { Db } from '#cekirdek/db.ts';
import type { Hukum, Tutan, TutanTuru } from '../../tutan-kurallar.ts';

// 5563: tutulan parçanın kaydı (gölge). Bu tabloları yalnız bu dosya okur ve yazar; hiçbir liste, ekran ve sınır onları okumaz.
export interface TutanOlayi { olay: 'tut' | 'birak' | 'kapanis'; tur: TutanTuru; kayit: string; hareketId: number | null; hukum: Hukum | null }
export interface IslenecekHareket {
  id: number; kaynakKonumId: number | null; hedefKonumId: number | null; partiId: number | null; hedefPartiId: number | null; kaynakStatuId: number | null; hedefStatuId: number | null;
  kaynakKalite: string | null; hedefKalite: string | null; miktar: string; isEmriId: number | null;
}
export interface DilimHam {
  id: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string; miktar: string; isEmriId: number | null; bilinmiyor: boolean; tutanlar: Tutan[]; olusma: string;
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
  db.sorgu("INSERT INTO stok_tutan_olayi (olay, tur, kayit, hukum, kisi_id, hareket_id) VALUES ('kapanis', $1, $2, $3, $4, (SELECT max(id) FROM stok_hareketi))", [o.tur, o.kayit, o.hukum, o.kisiId]);
export const donusumYaz = (db: Db, d: { cikisHareketId: number; girisHareketId: number; miktar: string; urunMiktari: string }): Promise<unknown> => db.sorgu(
  'INSERT INTO stok_tutan_donusum (cikis_hareket_id, giris_hareket_id, miktar, urun_miktari) VALUES ($1, $2, $3, $4) ON CONFLICT ON CONSTRAINT stok_tutan_donusum_tek DO NOTHING',
  [d.cikisHareketId, d.girisHareketId, d.miktar, d.urunMiktari]);

// Kaydın başladığı hareket: ilk tutmanın ya da dönüşümle gelen ilk girişin hareketi. Yoksa malzemede tutulan parça hiç olmamıştır.
export async function baslangic(db: Db, malzemeId: number): Promise<number | null> {
  const b = await db.tek<{ id: string | null }>(
    `SELECT LEAST((SELECT min(o.hareket_id) FROM stok_tutan_olayi o JOIN stok_hareketi h ON h.id = o.hareket_id WHERE h.malzeme_id = $1 AND o.olay = 'tut'),
                  (SELECT min(t.giris_hareket_id) FROM stok_tutan_tasinan t JOIN stok_hareketi h ON h.id = t.giris_hareket_id WHERE h.malzeme_id = $1))::text AS id`, [malzemeId]);
  return b?.id == null ? null : Number(b.id);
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
// Verilen kayıtların bu malzemede daha işlenmemiş kapanışları, çapalarıyla.
export const islenmemisKapanislar = (db: Db, malzemeId: number, kayitlar: readonly string[]): Promise<{ id: number; tur: TutanTuru; kayit: string; hukum: Hukum; capa: number }[]> => db.sorgu(
  `SELECT o.id::int AS id, o.tur, o.kayit, o.hukum, COALESCE(o.hareket_id, 0)::int AS capa FROM stok_tutan_olayi o
    WHERE o.olay = 'kapanis' AND o.tur || '/' || o.kayit = ANY($2::text[])
      AND NOT EXISTS (SELECT 1 FROM stok_tutan_islenen i WHERE i.malzeme_id = $1 AND i.olay_id = o.id)
    ORDER BY o.id`, [malzemeId, [...kayitlar]]);
// Malzemede bir kez tutmuş kayıtlar: kapanışı aranacak olanlar.
export const tutmusKayitlar = async (db: Db, malzemeId: number): Promise<string[]> => (await db.sorgu<{ k: string }>(
  `SELECT DISTINCT o.tur || '/' || o.kayit AS k FROM stok_tutan_olayi o JOIN stok_hareketi h ON h.id = o.hareket_id WHERE h.malzeme_id = $1 AND o.olay = 'tut'`, [malzemeId])).map((x) => x.k);
export const donusumler = (db: Db, hareketIdler: readonly number[]): Promise<{ cikisHareketId: number; girisHareketId: number; miktar: string; urunMiktari: string }[]> => db.sorgu(
  `SELECT cikis_hareket_id::int AS "cikisHareketId", giris_hareket_id::int AS "girisHareketId", miktar::text AS miktar, urun_miktari::text AS "urunMiktari"
     FROM stok_tutan_donusum WHERE cikis_hareket_id = ANY($1::bigint[]) ORDER BY id`, [[...hareketIdler]]);
// Malzemenin girişlerine taşınmış, daha dilime işlenmemiş tutmalar; giriş hareketi önceden işlenmiş olabilir (gec).
export const bekleyenTasinanlar = (db: Db, malzemeId: number): Promise<{ id: number; kaynakMalzemeId: number; girisHareketId: number; urunMiktari: string; bilinmiyor: boolean; tutanlar: Tutan[]; gec: boolean }[]> => db.sorgu(
  `SELECT t.id::int AS id, c.malzeme_id AS "kaynakMalzemeId", t.giris_hareket_id::int AS "girisHareketId", t.urun_miktari::text AS "urunMiktari", t.bilinmiyor, t.tutanlar,
          EXISTS (SELECT 1 FROM stok_tutan_islenen i WHERE i.hareket_id = t.giris_hareket_id) AS gec
     FROM stok_tutan_tasinan t JOIN stok_hareketi h ON h.id = t.giris_hareket_id JOIN stok_hareketi c ON c.id = t.cikis_hareket_id
    WHERE h.malzeme_id = $1 AND NOT t.islendi ORDER BY t.id`, [malzemeId]);
export const tasinanYaz = (db: Db, t: { cikisHareketId: number; girisHareketId: number; miktar: string; urunMiktari: string; bilinmiyor: boolean; tutanlar: readonly Tutan[] }): Promise<unknown> => db.sorgu(
  'INSERT INTO stok_tutan_tasinan (cikis_hareket_id, giris_hareket_id, miktar, urun_miktari, bilinmiyor, tutanlar) VALUES ($1, $2, $3, $4, $5, $6::jsonb)',
  [t.cikisHareketId, t.girisHareketId, t.miktar, t.urunMiktari, t.bilinmiyor, JSON.stringify(t.tutanlar)]);
export const tasinanlariIsaretle = (db: Db, idler: readonly number[]): Promise<unknown> =>
  db.sorgu('UPDATE stok_tutan_tasinan SET islendi = true WHERE id = ANY($1::bigint[])', [[...idler]]);
export const hedefYeri = (db: Db, hareketId: number): Promise<{ konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string; miktar: string; isEmriId: number | null } | null> => db.tek(
  `SELECT hedef_konum_id AS "konumId", COALESCE(hedef_parti_id, parti_id)::int AS "partiId", hedef_statu_id AS "statuId", COALESCE(hedef_kalite_durumu, 'serbest') AS "kaliteDurumu", miktar::text AS miktar,
          is_emri_id AS "isEmriId"
     FROM stok_hareketi WHERE id = $1 AND hedef_konum_id IS NOT NULL`, [hareketId]);

export const dilimler = (db: Db, malzemeId: number): Promise<DilimHam[]> => db.sorgu(
  `SELECT d.id::int AS id, d.konum_id AS "konumId", d.parti_id::int AS "partiId", d.statu_id AS "statuId", d.kalite_durumu AS "kaliteDurumu", d.miktar::text AS miktar,
          d.is_emri_id AS "isEmriId", d.bilinmiyor, d.tutanlar, d.olusma::text AS olusma
     FROM stok_tutan_dilim d WHERE d.malzeme_id = $1 ORDER BY d.id`, [malzemeId]);
// Malzemenin dilimleri bütün olarak yeniden yazılır: dilim sayısı azdır, işleme sırası tek işlemdedir (malzemeyiDene).
export async function dilimleriYaz(
  db: Db, malzemeId: number,
  yeni: readonly { konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string; miktar: string; isEmriId: number | null; bilinmiyor: boolean; tutanlar: readonly Tutan[]; olusma: string | null }[],
): Promise<void> {
  await db.sorgu('DELETE FROM stok_tutan_dilim WHERE malzeme_id = $1', [malzemeId]);
  for (const d of yeni) {
    await db.sorgu(
      `INSERT INTO stok_tutan_dilim (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, is_emri_id, bilinmiyor, tutanlar, olusma)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, COALESCE($10::timestamptz, clock_timestamp()))`,
      [malzemeId, d.konumId, d.partiId, d.statuId, d.kaliteDurumu, d.miktar, d.isEmriId, d.bilinmiyor, JSON.stringify(d.tutanlar), d.olusma]);
  }
}
export const islendiYaz = async (db: Db, malzemeId: number, hareketIdler: readonly number[], olayIdler: readonly number[]): Promise<void> => {
  await db.sorgu('INSERT INTO stok_tutan_islenen (malzeme_id, hareket_id) SELECT $1, x FROM unnest($2::bigint[]) AS x ON CONFLICT DO NOTHING', [malzemeId, [...hareketIdler]]);
  await db.sorgu('INSERT INTO stok_tutan_islenen (malzeme_id, olay_id) SELECT $1, x FROM unnest($2::bigint[]) AS x ON CONFLICT DO NOTHING', [malzemeId, [...olayIdler]]);
};
// Malzemenin kaydının bugüne dek işlenmiş en eski hareketi; ondan eski hareket, kayıt başladıktan sonra öğrenilmiş geçmiştir.
export const ilkIslenen = async (db: Db, malzemeId: number): Promise<number | null> =>
  (await db.tek<{ id: number | null }>('SELECT min(hareket_id)::int AS id FROM stok_tutan_islenen WHERE malzeme_id = $1 AND hareket_id IS NOT NULL', [malzemeId]))?.id ?? null;
// Bu malzemenin girişlerine dönüşen, çıkışı daha işlenmemiş başka malzemeler: tutmaları önce onlardan taşınmalıdır.
export const islenmemisKaynaklar = async (db: Db, malzemeId: number): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `SELECT DISTINCT c.malzeme_id AS id FROM stok_tutan_donusum x JOIN stok_hareketi g ON g.id = x.giris_hareket_id JOIN stok_hareketi c ON c.id = x.cikis_hareket_id
    WHERE g.malzeme_id = $1 AND c.malzeme_id <> $1 AND NOT EXISTS (SELECT 1 FROM stok_tutan_islenen i WHERE i.hareket_id = c.id)
    ORDER BY 1`, [malzemeId])).map((x) => x.id);
// Malzemenin yer yer bakiyesi; dilim toplamı bununla sınanır.
export const yerBakiyeleri = (db: Db, malzemeId: number): Promise<{ konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string; miktar: string }[]> => db.sorgu(
  `SELECT konum_id AS "konumId", parti_id::int AS "partiId", statu_id AS "statuId", kalite_durumu AS "kaliteDurumu", sum(miktar)::text AS miktar
     FROM stok_bakiye WHERE malzeme_id = $1 GROUP BY 1, 2, 3, 4`, [malzemeId]);
