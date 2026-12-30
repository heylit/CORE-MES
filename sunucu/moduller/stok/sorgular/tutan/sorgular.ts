import type { Db } from '#cekirdek/db.ts';
import type { HareketOlayi, Hukum, Tutan, TutanTuru } from '../../tutan-kurallar.ts';

// 5563: tutulan parçanın kaydı (gölge). Bu tabloları yalnız bu dosya okur ve yazar; hiçbir liste, ekran ve sınır onları okumaz.
export interface TutanOlayi { olay: HareketOlayi | 'kapanis'; tur: TutanTuru; kayit: string; hareketId: number | null; hukum: Hukum | null }
export interface IslenecekHareket {
  id: number; kaynakKonumId: number | null; hedefKonumId: number | null; partiId: number | null; hedefPartiId: number | null; kaynakStatuId: number | null; hedefStatuId: number | null;
  kaynakKalite: string | null; hedefKalite: string | null; miktar: string; isEmriId: number | null; uretimEmriId: number | null; geriAlinanId: number | null; aciklama: string | null; zaman: string;
}
export interface DilimHam {
  id: number; yas: number | null; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string; miktar: string; isEmriId: number | null; uretimEmriId: number | null; bilinmiyor: boolean; tutanlar: Tutan[]; olusma: string;
}

// Olayı çağıran söyler.
export const hareketOlayiYaz = (db: Db, o: { olay: HareketOlayi; tur: TutanTuru; kayit: string; hareketId: number; kisiId: number | null }): Promise<unknown> => db.sorgu(
  'INSERT INTO stok_tutan_olayi (olay, tur, kayit, hareket_id, kisi_id) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING', [o.olay, o.tur, o.kayit, o.hareketId, o.kisiId]);
// Hareketin kalitesinden okunur: kırmızıya giren tutma, kırmızıdan çıkan bırakmadır; kırmızı kalan taşıma olay değildir.
export const kalitedenOlayYaz = (db: Db, o: { tur: TutanTuru; kayit: string; hareketId: number; kisiId: number | null }): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_tutan_olayi (olay, tur, kayit, hareket_id, kisi_id)
   SELECT CASE WHEN h.hedef_kalite_durumu = 'red' THEN 'tut' ELSE 'birak' END, $1, $2, h.id, $4
     FROM stok_hareketi h
    WHERE h.id = $3 AND h.kaynak_kalite_durumu IS DISTINCT FROM h.hedef_kalite_durumu AND 'red' IN (h.hedef_kalite_durumu, h.kaynak_kalite_durumu)
   ON CONFLICT DO NOTHING`, [o.tur, o.kayit, o.hareketId, o.kisiId]);
export const hataliLotOlayiYaz = (db: Db, h: { hareketId: number; kisiId: number }): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_tutan_olayi (olay, tur, kayit, hareket_id, kisi_id)
   SELECT 'tut', 'hatali', r.hatali_kaydi_id::text, h.id, $2 FROM stok_hareketi h JOIN stok_parti p ON p.id = COALESCE(h.hedef_parti_id, h.parti_id) JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
    WHERE h.id = $1 AND r.hatali_kaydi_id IS NOT NULL ON CONFLICT DO NOTHING`, [h.hareketId, h.kisiId]);
export const lotRetleriniBirak = (db: Db, o: { hareketId: number; kisiId: number; emirler: readonly number[]; basliklar: readonly string[] | null }): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_tutan_olayi (olay, tur, kayit, hareket_id, kisi_id)
   SELECT DISTINCT 'birak', 'lot_reddi', o.kayit, $1::bigint, $2::int
     FROM stok_tutan_olayi o JOIN stok_hareketi t ON t.id = o.hareket_id
    WHERE o.tur = 'lot_reddi' AND o.olay = 'tut' AND split_part(o.kayit, '/', 1) = ANY($3::text[])
      AND ($4::text[] IS NULL OR EXISTS (SELECT 1 FROM unnest($4::text[]) AS r(baslik) WHERE starts_with(t.aciklama, r.baslik)))
   ON CONFLICT DO NOTHING`, [o.hareketId, o.kisiId, o.emirler.map(String), o.basliklar]);
export const lotunTutmalariniBirak = (db: Db, o: { tur: 'mal_kabul' | 'sartli_fason'; hareketId: number; kisiId: number }): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_tutan_olayi (olay, tur, kayit, hareket_id, kisi_id)
   SELECT DISTINCT 'birak', o.tur, o.kayit, b.id, $2::int
     FROM stok_hareketi b JOIN stok_hareketi t ON t.malzeme_id = b.malzeme_id AND COALESCE(t.hedef_parti_id, t.parti_id) = COALESCE(b.hedef_parti_id, b.parti_id)
     JOIN stok_tutan_olayi o ON o.hareket_id = t.id AND o.tur = $3 AND o.olay = 'tut'
    WHERE b.id = $1 ON CONFLICT DO NOTHING`, [o.hareketId, o.kisiId, o.tur]);
// Lotta ilk parça ya da ölçüm kararını beklemiş işler.
export const lottaKararBekleyenIsler = async (db: Db, hareketId: number): Promise<number[]> => (await db.sorgu<{ is: number }>(
  `SELECT DISTINCT t.uretim_emri_id AS is
     FROM stok_hareketi b JOIN stok_hareketi t ON t.malzeme_id = b.malzeme_id AND COALESCE(t.hedef_parti_id, t.parti_id) = COALESCE(b.hedef_parti_id, b.parti_id)
     JOIN stok_tutan_olayi o ON o.hareket_id = t.id AND o.tur IN ('ilk_parca', 'olcum') AND o.olay = 'tut'
    WHERE b.id = $1 AND t.uretim_emri_id IS NOT NULL`, [hareketId])).map((x) => x.is);
export const islerinKararTutmalariniBirak = (db: Db, o: { hareketId: number; kisiId: number; isler: readonly number[] }): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_tutan_olayi (olay, tur, kayit, hareket_id, kisi_id)
   SELECT DISTINCT 'birak', o.tur, o.kayit, b.id, $2::int
     FROM stok_hareketi b JOIN stok_hareketi t ON t.malzeme_id = b.malzeme_id AND COALESCE(t.hedef_parti_id, t.parti_id) = COALESCE(b.hedef_parti_id, b.parti_id)
     JOIN stok_tutan_olayi o ON o.hareket_id = t.id AND o.tur IN ('ilk_parca', 'olcum') AND o.olay = 'tut'
    WHERE b.id = $1 AND t.uretim_emri_id = ANY($3::int[]) ON CONFLICT DO NOTHING`, [o.hareketId, o.kisiId, o.isler]);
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
const HAREKET_SECIMI = `SELECT h.id::int AS id, h.kaynak_konum_id AS "kaynakKonumId", h.hedef_konum_id AS "hedefKonumId", h.parti_id::int AS "partiId", h.hedef_parti_id::int AS "hedefPartiId",
          h.kaynak_statu_id AS "kaynakStatuId", h.hedef_statu_id AS "hedefStatuId", h.kaynak_kalite_durumu AS "kaynakKalite", h.hedef_kalite_durumu AS "hedefKalite",
          h.miktar::text AS miktar, h.is_emri_id AS "isEmriId", h.uretim_emri_id AS "uretimEmriId", h.geri_alinan_id::int AS "geriAlinanId", h.aciklama, h.zaman::text AS zaman
     FROM stok_hareketi h`;
export const islenmemisHareketler = (db: Db, malzemeId: number, ilkHareketId: number): Promise<IslenecekHareket[]> => db.sorgu(
  `${HAREKET_SECIMI} WHERE h.malzeme_id = $1 AND h.id >= $2 AND NOT EXISTS (SELECT 1 FROM stok_tutan_islenen i WHERE i.hareket_id = h.id)
    ORDER BY h.id`, [malzemeId, ilkHareketId]);
export const hareketBul = (db: Db, id: number): Promise<IslenecekHareket | null> => db.tek(`${HAREKET_SECIMI} WHERE h.id = $1`, [id]);
// Hareketin götürdüğü dilimlerin önceki hâli; hareket geri alınınca okunur.
export const saklananlar = (db: Db, hareketId: number): Promise<{ miktar: string; bilinmiyor: boolean; tutanlar: Tutan[]; yas: number; isEmriId: number | null; uretimEmriId: number | null }[]> => db.sorgu(
  `SELECT miktar::text AS miktar, bilinmiyor, tutanlar, yas::float8 AS yas, is_emri_id AS "isEmriId", uretim_emri_id AS "uretimEmriId" FROM stok_tutan_tasinan
    WHERE cikis_hareket_id = $1 AND giris_hareket_id IS NULL ORDER BY id`, [hareketId]);
export const saklananYaz = (db: Db, hareketId: number, d: { miktar: string; bilinmiyor: boolean; tutanlar: readonly Tutan[]; yas: number; isEmriId: number | null; uretimEmriId: number | null }): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_tutan_tasinan (cikis_hareket_id, giris_hareket_id, miktar, urun_miktari, bilinmiyor, tutanlar, yas, is_emri_id, uretim_emri_id, islendi) VALUES ($1, NULL, $2, $2, $3, $4::jsonb, $5, $6, $7, true)`,
  [hareketId, d.miktar, d.bilinmiyor, JSON.stringify(d.tutanlar), d.yas, d.isEmriId, d.uretimEmriId]);
// Kayıtların iki hareket arasında yazılmış kapanışları: ilkinden sonra, ikincisinden önce işlenirler.
export const aradakiKapanislar = (db: Db, kayitlar: readonly string[], ilk: number, son: number): Promise<{ id: number; tur: TutanTuru; kayit: string; hukum: Hukum }[]> => db.sorgu(
  `SELECT id::int AS id, tur, kayit, hukum FROM stok_tutan_olayi WHERE olay = 'kapanis' AND tur || '/' || kayit = ANY($1::text[]) AND hareket_id >= $2 AND hareket_id < $3 ORDER BY id`,
  [[...kayitlar], ilk, son]);
// Kısmi azaltmada giriş bütün geri alınıp artanı yeniden yazılır; artanın dilimleri eski girişindir. Verilen giriş ve onun doğduğu eski girişler.
export const girisinKokenleri = async (db: Db, girisId: number): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `WITH RECURSIVE k (id) AS (
     SELECT $1::bigint
     UNION SELECT r.geri_alinan_id FROM k JOIN stok_tutan_donusum d ON d.giris_hareket_id = k.id JOIN stok_hareketi r ON r.id = d.cikis_hareket_id
            WHERE r.geri_alinan_id IS NOT NULL AND r.id > k.id)
   SELECT id::int AS id FROM k`, [girisId])).map((x) => x.id);
// Girişlere dönüşümle gelmiş kayıtlar.
export const gelmisKayitlar = async (db: Db, girisler: readonly number[]): Promise<{ tur: TutanTuru; kayit: string }[]> => db.sorgu(
  `SELECT DISTINCT t->>'tur' AS tur, t->>'kayit' AS kayit FROM stok_tutan_tasinan x, jsonb_array_elements(x.tutanlar) t WHERE x.giris_hareket_id = ANY($1::bigint[])`, [[...girisler]]);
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
export const donusumler = (db: Db, hareketIdler: readonly number[]): Promise<{ cikisHareketId: number; girisHareketId: number; miktar: string; urunMiktari: string; ayniMalzeme: boolean; artan: boolean }[]> => db.sorgu(
  `SELECT d.cikis_hareket_id::int AS "cikisHareketId", d.giris_hareket_id::int AS "girisHareketId", d.miktar::text AS miktar, d.urun_miktari::text AS "urunMiktari",
          c.malzeme_id = g.malzeme_id AS "ayniMalzeme", c.geri_alinan_id IS NOT NULL AND c.malzeme_id = g.malzeme_id AND g.id < c.id AS artan
     FROM stok_tutan_donusum d JOIN stok_hareketi c ON c.id = d.cikis_hareket_id JOIN stok_hareketi g ON g.id = d.giris_hareket_id
    WHERE d.cikis_hareket_id = ANY($1::bigint[]) ORDER BY d.id`, [[...hareketIdler]]);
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
  `SELECT d.id::int AS id, d.yas::float8 AS yas, d.konum_id AS "konumId", d.parti_id::int AS "partiId", d.statu_id AS "statuId", d.kalite_durumu AS "kaliteDurumu", d.miktar::text AS miktar,
          d.is_emri_id AS "isEmriId", d.uretim_emri_id AS "uretimEmriId", d.bilinmiyor, d.tutanlar, d.olusma::text AS olusma
     FROM stok_tutan_dilim d WHERE d.malzeme_id = $1 ORDER BY d.yas NULLS FIRST, d.id`, [malzemeId]);
// Malzemenin dilimleri bütün olarak yeniden yazılır: dilim sayısı azdır, işleme sırası tek işlemdedir (malzemeyiDene).
export async function dilimleriYaz(
  db: Db, malzemeId: number,
  yeni: readonly { konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string; miktar: string; isEmriId: number | null; uretimEmriId: number | null; bilinmiyor: boolean; tutanlar: readonly Tutan[]; olusma: string | null; yas: number }[],
): Promise<void> {
  await db.sorgu('DELETE FROM stok_tutan_dilim WHERE malzeme_id = $1', [malzemeId]);
  for (const d of yeni) {
    await db.sorgu(
      `INSERT INTO stok_tutan_dilim (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, is_emri_id, bilinmiyor, tutanlar, olusma, yas, uretim_emri_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, COALESCE($10::timestamptz, clock_timestamp()), $11, $12)`,
      [malzemeId, d.konumId, d.partiId, d.statuId, d.kaliteDurumu, d.miktar, d.isEmriId, d.bilinmiyor, JSON.stringify(d.tutanlar), d.olusma, d.yas, d.uretimEmriId]);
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
