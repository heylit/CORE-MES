import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { KARARINI_BEKLER } from '../../red-paylari-kurallar.ts';
import type { HareketOlayi, Hukum, Tutan, TutanTuru } from '../../tutan-kurallar.ts';
import type { GeceDurumu, KapanisEnCok } from '../../tutan-gece-kurallar.ts';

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
// Lotların malzemeleri de yazılır: kapanış, kaydın kendi tutmadığı ama kapanışta sorulan malzemede de işlenir.
export const kapanisOlayiYaz = (db: Db, o: { tur: TutanTuru; kayit: string; hukum: Hukum; kisiId: number | null; enCok?: KapanisEnCok | null }): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_tutan_olayi (olay, tur, kayit, hukum, kisi_id, hareket_id, en_cok)
   VALUES ('kapanis', $1, $2, $3, $4, (SELECT max(id) FROM stok_hareketi), $5::jsonb || jsonb_build_object('malzemeler', (
     SELECT COALESCE(jsonb_agg(DISTINCT p.malzeme_id), '[]'::jsonb) FROM jsonb_array_elements($5::jsonb->'lotlar') l JOIN stok_parti p ON p.id = (l->>'parti')::bigint)))`,
  [o.tur, o.kayit, o.hukum, o.kisiId, o.enCok == null ? null : JSON.stringify(o.enCok)]);
export const kararKapanisiYaz = (db: Db, o: { tur: TutanTuru; kayit: string; hukum: Hukum; kisiId: number | null }): Promise<unknown> => db.sorgu(
  `INSERT INTO stok_tutan_olayi (olay, tur, kayit, hukum, kisi_id, hareket_id)
   SELECT 'kapanis', $1::text, $2::text, $3::text, $4::int, (SELECT max(id) FROM stok_hareketi) WHERE EXISTS (SELECT 1 FROM stok_tutan_olayi WHERE tur = $1 AND kayit = $2 AND olay = 'tut')`,
  [o.tur, o.kayit, o.hukum, o.kisiId]);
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
// Verilen kayıtların ve lotu bu malzemede sorulmuş kapanışların daha işlenmemişleri, çapalarıyla. Bırakması bu turda okunmamış kapanış (arada yazılmıştır)
// hareketleriyle birlikte sonraki tura kalır.
export const islenmemisKapanislar = (
  db: Db, malzemeId: number, kayitlar: readonly string[], hareketIdler: readonly number[],
): Promise<{ id: number; tur: TutanTuru; kayit: string; hukum: Hukum; capa: number; lotlar: number[] | null; hareketler: number[] | null }[]> => db.sorgu(
  `SELECT o.id::int AS id, o.tur, o.kayit, o.hukum, COALESCE(o.hareket_id, 0)::int AS capa, o.en_cok->'hareketler' AS hareketler, jsonb_path_query_array(o.en_cok, '$.lotlar[*].parti') AS lotlar
     FROM stok_tutan_olayi o
    WHERE o.olay = 'kapanis' AND (o.tur || '/' || o.kayit = ANY($2::text[]) OR o.en_cok->'malzemeler' @> to_jsonb($1::int))
      AND NOT EXISTS (SELECT 1 FROM stok_tutan_islenen i WHERE i.malzeme_id = $1 AND i.olay_id = o.id)
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(o.en_cok->'hareketler') x JOIN stok_hareketi h ON h.id = x::bigint
                       WHERE h.malzeme_id = $1 AND h.id <> ALL($3::bigint[]) AND NOT EXISTS (SELECT 1 FROM stok_tutan_islenen i WHERE i.hareket_id = h.id))
    ORDER BY o.id`, [malzemeId, [...kayitlar], [...hareketIdler]]);
// Malzemede bir kez tutmuş kayıtlar: kapanışı aranacak olanlar.
export const tutmusKayitlar = async (db: Db, malzemeId: number): Promise<string[]> => (await db.sorgu<{ k: string }>(
  `SELECT DISTINCT o.tur || '/' || o.kayit AS k FROM stok_tutan_olayi o JOIN stok_hareketi h ON h.id = o.hareket_id WHERE h.malzeme_id = $1 AND o.olay = 'tut'`, [malzemeId])).map((x) => x.k);
export const donusumler = (db: Db, hareketIdler: readonly number[]): Promise<{ cikisHareketId: number; girisHareketId: number; miktar: string; urunMiktari: string; ayniMalzeme: boolean; artan: boolean; cikisin: boolean }[]> => db.sorgu(
  `SELECT d.cikis_hareket_id::int AS "cikisHareketId", d.giris_hareket_id::int AS "girisHareketId", d.miktar::text AS miktar, d.urun_miktari::text AS "urunMiktari",
          c.malzeme_id = g.malzeme_id AS "ayniMalzeme", c.geri_alinan_id IS NOT NULL AND c.malzeme_id = g.malzeme_id AND g.id < c.id AS artan, g.hedef_konum_id IS NULL AS cikisin
     FROM stok_tutan_donusum d JOIN stok_hareketi c ON c.id = d.cikis_hareket_id JOIN stok_hareketi g ON g.id = d.giris_hareket_id
    WHERE d.cikis_hareket_id = ANY($1::bigint[]) ORDER BY d.id`, [[...hareketIdler]]);
// Malzemenin girişlerine taşınmış, daha dilime işlenmemiş tutmalar; giriş hareketi önceden işlenmiş olabilir (gec).
export const bekleyenTasinanlar = (db: Db, malzemeId: number): Promise<{ id: number; kaynakMalzemeId: number; girisHareketId: number; urunMiktari: string; bilinmiyor: boolean; tutanlar: Tutan[]; gec: boolean; aynen: boolean }[]> => db.sorgu(
  `SELECT t.id::int AS id, c.malzeme_id AS "kaynakMalzemeId", t.giris_hareket_id::int AS "girisHareketId", t.urun_miktari::text AS "urunMiktari", t.bilinmiyor, t.tutanlar, c.hedef_konum_id IS NOT NULL AS aynen,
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

// ---- Gece karşılaştırması (3b-1c) --------------------------------------------------------------------------------------
const TUTULAN = "('red', 'karar_bekliyor')";
// Tutması olmuş, tutulan parçası olan ya da kapanışta sorulmuş her malzeme; en uzun süredir işlenmeyen önce.
export const geceMalzemeleri = async (db: Db): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `SELECT m.id FROM (
     SELECT malzeme_id AS id FROM stok_bakiye WHERE kalite_durumu IN ${TUTULAN} AND miktar > 0
     UNION SELECT h.malzeme_id FROM stok_tutan_olayi o JOIN stok_hareketi h ON h.id = o.hareket_id WHERE o.olay <> 'kapanis'
     UNION SELECT h.malzeme_id FROM stok_tutan_donusum d JOIN stok_hareketi h ON h.id = d.giris_hareket_id
     UNION SELECT x::int FROM stok_tutan_olayi o, jsonb_array_elements_text(o.en_cok->'malzemeler') x
   ) m LEFT JOIN (SELECT malzeme_id, max(zaman) AS son FROM stok_tutan_gece_malzeme WHERE sonuc = 'islendi' GROUP BY 1) g ON g.malzeme_id = m.id
   ORDER BY g.son NULLS FIRST, m.id`)).map((x) => x.id);
// Her malzemenin yer yer bakiyesi ve kaydı; bilinmiyor, uygunsuzluktan önce kimin tuttuğu yazılmamış parçayı da sayar. Serbest ve şartlı yerde yalnız tutması süren dilim sayılır.
export const geceSatirlari = (db: Db): Promise<{ malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kalite: string; bakiye: string; dilim: string; bilinmiyor: string }[]> => db.sorgu(
  `SELECT malzeme_id AS "malzemeId", konum_id AS "konumId", parti_id::int AS "partiId", statu_id AS "statuId", kalite, sum(b)::text AS bakiye, sum(d)::text AS dilim, sum(x)::text AS bilinmiyor FROM (
     SELECT malzeme_id, konum_id, parti_id, statu_id, kalite_durumu AS kalite, miktar AS b, 0 AS d, 0 AS x FROM stok_bakiye
      WHERE kalite_durumu IN ${TUTULAN}
     UNION ALL
     SELECT malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, 0, CASE WHEN NOT bilinmiyor AND NOT (kalite_durumu IN ${TUTULAN} AND d.tutanlar @> '[{"oncesi": true}]') AND (kalite_durumu IN ${TUTULAN} OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(d.tutanlar) t WHERE t->>'hukum' IS NULL OR t->>'hukum' = 'birakmayan' OR (t->>'hukum' = 'yeniden_isle' AND NOT (t->>'kaldirildi')::boolean))) THEN miktar ELSE 0 END,
            CASE WHEN bilinmiyor OR (kalite_durumu IN ${TUTULAN} AND d.tutanlar @> '[{"oncesi": true}]') THEN miktar ELSE 0 END
       FROM stok_tutan_dilim d) z
    GROUP BY malzeme_id, konum_id, parti_id, statu_id, kalite HAVING sum(b) <> 0 OR sum(d) > 0 OR sum(x) > 0 ORDER BY 1, 2, 3, 4, 5`);
// Kaydı başlamış ve daha işlenmemiş hareketi olan malzemeler: bu gece karşılaştırılmaz.
export const islenmemisMalzemeler = async (db: Db): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `SELECT ilk.malzeme_id AS id FROM (SELECT malzeme_id, min(hareket_id) AS ilk FROM stok_tutan_islenen WHERE hareket_id IS NOT NULL GROUP BY 1) ilk
    WHERE EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.malzeme_id = ilk.malzeme_id AND h.id >= ilk.ilk AND NOT EXISTS (SELECT 1 FROM stok_tutan_islenen i WHERE i.hareket_id = h.id))
   UNION SELECT h.malzeme_id FROM stok_tutan_olayi o JOIN stok_hareketi h ON h.id = o.hareket_id WHERE o.olay = 'tut' AND NOT EXISTS (SELECT 1 FROM stok_tutan_islenen i WHERE i.hareket_id = h.id)
   UNION SELECT h.malzeme_id FROM stok_tutan_tasinan t JOIN stok_hareketi h ON h.id = t.giris_hareket_id WHERE NOT t.islendi`)).map((x) => x.id);
// son hareketinden sonra tutulan kaliteye olay yazılmadan girenler. Olaysız yol türünden ya da açıklamasından bilinir, girdisinin tutanıyla gelen kısmı düşülür; ötekilerin nedeni bilinmez, dönmez.
// Gelmeden sayılıp kırmızı yazılan parçayı önceki operasyonun kaydı tutar; onun parçası daha yerindedir, bu yüzden buraya tutma yazılmaz.
// ilkSon: ilk gecenin son hareketi; ondan önceki hareketin geri alınması kayıttan önceki parçayı döndürür.
export const olaysizGirisler = (db: Db, g: { son: number; ilkSon: number; notlar: readonly string[] }): Promise<{
  id: number; malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kalite: string; miktar: string; yol: 'olaysiz' | 'tasima' | 'donusum' | 'donen';
}[]> => db.sorgu(
  `SELECT id, "malzemeId", "konumId", "partiId", "statuId", kalite, miktar::text AS miktar, yol FROM (
     SELECT h.id::float8 AS id, h.malzeme_id AS "malzemeId", h.hedef_konum_id AS "konumId", COALESCE(h.hedef_parti_id, h.parti_id)::int AS "partiId", h.hedef_statu_id AS "statuId", h.hedef_kalite_durumu AS kalite,
            CASE WHEN n.olaysiz THEN h.miktar - n.kayitli WHEN COALESCE(x.urun, 0) = 0 THEN h.miktar ELSE LEAST(x.urun, h.miktar) END AS miktar,
            CASE WHEN h.kaynak_kalite_durumu IN ${TUTULAN} OR (x.aynen AND x.urun > 0) THEN 'tasima'
                 WHEN n.olaysiz THEN 'olaysiz'
                 WHEN x.urun > 0 THEN 'donusum'
                 WHEN h.geri_alinan_id <= $2 THEN 'donen' END AS yol
       FROM stok_hareketi h
       LEFT JOIN LATERAL (SELECT sum(GREATEST(d.urun_miktari - COALESCE((SELECT sum(t.urun_miktari) FROM stok_tutan_tasinan t WHERE t.cikis_hareket_id = c.id AND t.giris_hareket_id = h.id), 0), 0)) AS urun, bool_and(c.hedef_konum_id IS NOT NULL) AS aynen FROM stok_tutan_donusum d JOIN stok_hareketi c ON c.id = d.cikis_hareket_id
                           WHERE d.giris_hareket_id = h.id AND c.kaynak_kalite_durumu IN ${TUTULAN}) x ON true
       CROSS JOIN LATERAL (SELECT COALESCE(h.kaynak_kalite_durumu, '') NOT IN ${TUTULAN} AND (h.tur = 'sayim_fazla' OR EXISTS (SELECT 1 FROM unnest($3::text[]) a WHERE strpos(h.aciklama, a) > 0)
                                    OR (h.onayli_eksi AND h.hedef_statu_id IS NOT NULL AND h.hedef_kalite_durumu = 'red' AND strpos(h.aciklama, $4) = 0)) AS olaysiz,
                                  COALESCE((SELECT sum(t.urun_miktari) FROM stok_tutan_tasinan t WHERE t.giris_hareket_id = h.id), 0) AS kayitli) n
      WHERE h.id > $1 AND h.hedef_kalite_durumu IN ${TUTULAN} AND NOT EXISTS (SELECT 1 FROM stok_tutan_olayi o WHERE o.hareket_id = h.id AND o.olay = 'tut')) z
    WHERE yol IS NOT NULL AND miktar > 0 ORDER BY id`, [g.son, g.ilkSon, [...g.notlar], KARARINI_BEKLER]);
// Kimin tuttuğu bilinmeyen tutmanın başka malzemeye geçişi, çıkış hareketinin sırasıyla; geri alınan çıkış aynı yolu ters döner.
export const bilinmeyenGecisleri = (db: Db, son: number): Promise<{ id: number; kaynak: number; hedef: number; miktar: string; urun: string }[]> => db.sorgu(
  `WITH t AS (SELECT t.cikis_hareket_id AS c, h.malzeme_id AS kaynak, g.malzeme_id AS hedef, sum(t.miktar) AS miktar, sum(t.urun_miktari) AS urun
                FROM stok_tutan_tasinan t JOIN stok_hareketi h ON h.id = t.cikis_hareket_id JOIN stok_hareketi g ON g.id = t.giris_hareket_id
               WHERE h.malzeme_id <> g.malzeme_id AND (t.bilinmiyor OR t.tutanlar @> '[{"oncesi": true}]') GROUP BY 1, 2, 3)
   SELECT c::float8 AS id, kaynak, hedef, miktar::text AS miktar, urun::text AS urun FROM t WHERE c > $1
   UNION ALL SELECT r.id::float8, t.hedef, t.kaynak, t.urun::text, t.miktar::text FROM t JOIN stok_hareketi r ON r.geri_alinan_id = t.c WHERE r.id > $1`, [son]);
// Lotlardan serbeste giren miktar (kapanışın açması, taşıma, statü değişimi).
export const serbesteGirenler = (db: Db, g: { son: number; partiler: readonly number[] }): Promise<{ id: number; malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kalite: string; miktar: string }[]> => db.sorgu(
  `SELECT id::float8 AS id, malzeme_id AS "malzemeId", hedef_konum_id AS "konumId", COALESCE(hedef_parti_id, parti_id)::int AS "partiId", hedef_statu_id AS "statuId", hedef_kalite_durumu AS kalite, miktar::text AS miktar
     FROM stok_hareketi WHERE id > $1 AND parti_id = ANY($2::bigint[]) AND kaynak_konum_id IS NOT NULL AND hedef_kalite_durumu = 'serbest'`, [g.son, [...g.partiler]]);
// Parçası ayrı lotta duran hatalı kayıtları ve malzeme başına tuttukları miktar; adedini ve kararını kaydın sahibi söyler.
export const hataliTutmalari = (db: Db): Promise<{ kayit: string; lotId: number; lotAdedi: number | null; malzemeler: number[]; dilimler: { m: number; miktar: string }[] }[]> => db.sorgu(
  `SELECT o.kayit, r.id AS "lotId", r.adet AS "lotAdedi", array_agg(DISTINCT h.malzeme_id) AS malzemeler,
          COALESCE((SELECT jsonb_agg(jsonb_build_object('m', x.malzeme_id, 'miktar', x.miktar::text)) FROM (SELECT d.malzeme_id, sum(d.miktar) AS miktar FROM stok_tutan_dilim d
             WHERE NOT d.bilinmiyor AND d.tutanlar @> jsonb_build_array(jsonb_build_object('tur', 'hatali', 'kayit', o.kayit, 'hukum', NULL)) GROUP BY d.malzeme_id) x), '[]') AS dilimler
     FROM stok_tutan_olayi o JOIN stok_hareketi h ON h.id = o.hareket_id JOIN stok_refakat_partisi r ON r.hatali_kaydi_id::text = o.kayit
    WHERE o.tur = 'hatali' AND o.olay = 'tut' GROUP BY o.kayit, r.id, r.adet ORDER BY o.kayit`);
export const sonHareketler = async (db: Db, y: { malzemeId: number; konumId: number | null }): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `SELECT id::float8 AS id FROM stok_hareketi WHERE malzeme_id = $1 AND ($2::int IS NULL OR $2 IN (kaynak_konum_id, hedef_konum_id)) ORDER BY stok_hareketi.id DESC LIMIT 3`, [y.malzemeId, y.konumId])).map((x) => x.id);
export const sonHareketNo = async (db: Db): Promise<number> => (await db.tek<{ id: number }>('SELECT COALESCE(max(id), 0)::float8 AS id FROM stok_hareketi'))!.id;

export interface GeceKapanisi { olayId: number; satirlar: { konum: number; parti: number | null; statu: number | null; acilan: string; bekleyen: string; bilinmiyor: string }[] }
export const geceMalzemeYaz = (db: Db, m: { gun: string; malzemeId: number; sonuc: 'islendi' | 'atlandi' | 'dustu'; sureMs: number; sayilar: object; kapanislar: readonly GeceKapanisi[] }): Promise<unknown> => db.sorgu(
  'INSERT INTO stok_tutan_gece_malzeme (gun, malzeme_id, sonuc, sure_ms, sayilar, kapanislar) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)',
  [m.gun, m.malzemeId, m.sonuc, Math.max(0, Math.round(m.sureMs)), JSON.stringify(m.sayilar), JSON.stringify(m.kapanislar)]);
export interface MalzemeToplami { malzemeId: number; tutmayaniBirakti: string; bilinmeyeniBirakti: string; oncedenBilinmeyen: string; takaslanan: string; tutanHareket: number }
// Malzemenin en son karşılaştırıldığı geceden sonra işlenenler; satırı yazılamadan yarıda kalmış gecenin işledikleri de içindedir.
// son: o gecenin gördüğü son işleme satırı; kalanlar: son gece karşılaştırılamamış malzemelerin daha eski yeri.
export const islenenToplamlari = (db: Db, g: { son: number; kalanlar: readonly { m: number; islenen: number }[] }): Promise<MalzemeToplami[]> => db.sorgu(
  `SELECT malzeme_id AS "malzemeId", sum((sayilar->>'tutmayaniBirakti')::numeric)::text AS "tutmayaniBirakti", sum((sayilar->>'bilinmeyeniBirakti')::numeric)::text AS "bilinmeyeniBirakti", sum((sayilar->>'oncedenBilinmeyen')::numeric)::text AS "oncedenBilinmeyen", COALESCE(sum((sayilar->>'takaslanan')::numeric), 0)::text AS takaslanan, sum((sayilar->>'tutanHareket')::int)::int AS "tutanHareket"
     FROM stok_tutan_gece_malzeme g LEFT JOIN unnest($2::int[], $3::bigint[]) k (m, islenen) ON k.m = g.malzeme_id
    WHERE sonuc = 'islendi' AND g.id > COALESCE(k.islenen, $1::bigint) GROUP BY 1`, [g.son, g.kalanlar.map((k) => k.m), g.kalanlar.map((k) => k.islenen)]);
export const sonIslemeNo = async (db: Db): Promise<number> => (await db.tek<{ id: number }>('SELECT COALESCE(max(id), 0)::float8 AS id FROM stok_tutan_gece_malzeme'))!.id;
export interface GeceHam { gun: string; bitis: string; durum: GeceDurumu; sonHareket: number; sayilar: unknown; bilinen: unknown; farklar: unknown; kapanislar: unknown }
const GECE = `to_char(gun, 'YYYY-MM-DD') AS gun, ${zamanMetni('bitis')} AS bitis, durum, son_hareket::float8 AS "sonHareket", sayilar, bilinen, farklar, kapanislar`;
export const sonGece = (db: Db): Promise<GeceHam | null> => db.tek(`SELECT ${GECE} FROM stok_tutan_gece ORDER BY stok_tutan_gece.gun DESC LIMIT 1`);
export const geceDurumlari = (db: Db): Promise<{ gun: string; durum: GeceDurumu; sonHareket: number; kapanislar: { sinif: string }[] }[]> => db.sorgu(
  'SELECT to_char(gun, \'YYYY-MM-DD\') AS gun, durum, son_hareket::float8 AS "sonHareket", kapanislar FROM stok_tutan_gece ORDER BY stok_tutan_gece.gun');
export const geceYaz = async (db: Db, g: { gun: string; baslangic: Date; durum: GeceDurumu; sonHareket: number; sayilar: object; bilinen: object; farklar: readonly object[]; kapanislar: readonly object[] }): Promise<boolean> => (await db.sorgu(
  `INSERT INTO stok_tutan_gece (gun, baslangic, durum, son_hareket, sayilar, bilinen, farklar, kapanislar) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb) ON CONFLICT (gun) DO NOTHING RETURNING gun`,
  [g.gun, g.baslangic, g.durum, g.sonHareket, JSON.stringify(g.sayilar), JSON.stringify(g.bilinen), JSON.stringify(g.farklar), JSON.stringify(g.kapanislar)])).length === 1;
// Daha sonucu yazılmamış uygunsuzluk kapanışları. bekliyor: malzemelerinden biri bu kapanışa kadar işlenmedi.
export const sonucsuzKapanislar = (db: Db): Promise<{ olayId: number; birakan: boolean; enCok: KapanisEnCok | null; bekliyor: boolean }[]> => db.sorgu(
  `SELECT o.id::float8 AS "olayId", o.hukum <> 'birakmayan' AS birakan, o.en_cok AS "enCok", EXISTS (
            SELECT 1 FROM (SELECT x::int AS m FROM jsonb_array_elements_text(o.en_cok->'malzemeler') x
                           UNION SELECT h.malzeme_id FROM stok_tutan_olayi t JOIN stok_hareketi h ON h.id = t.hareket_id WHERE t.tur = o.tur AND t.kayit = o.kayit AND t.olay = 'tut' AND t.hareket_id <= o.hareket_id) m
             WHERE NOT EXISTS (SELECT 1 FROM stok_tutan_islenen i WHERE i.malzeme_id = m.m AND i.olay_id = o.id)) AS bekliyor
     FROM stok_tutan_olayi o WHERE o.olay = 'kapanis' AND o.tur = 'uygunsuzluk'
      AND NOT EXISTS (SELECT 1 FROM stok_tutan_gece g WHERE g.kapanislar @> jsonb_build_array(jsonb_build_object('olay', o.id))) ORDER BY o.id`);
export const kapanisPaylari = (db: Db, olaylar: readonly number[]): Promise<GeceKapanisi[]> => db.sorgu(
  `SELECT (k->>'olayId')::float8 AS "olayId", k->'satirlar' AS satirlar FROM stok_tutan_gece_malzeme g, jsonb_array_elements(g.kapanislar) k WHERE (k->>'olayId')::bigint = ANY($1::bigint[])`, [[...olaylar]]);
export const partiMalzemeleri = (db: Db, partiler: readonly number[]): Promise<{ id: number; malzemeId: number }[]> => db.sorgu(
  'SELECT id::int AS id, malzeme_id AS "malzemeId" FROM stok_parti WHERE id = ANY($1::bigint[])', [[...partiler]]);
// Kapanışın bırakmaları: her yerden çıkan kırmızı, kırmızı kalarak giren düşülmüş (karantinadan çıkan parça önce taşınır, sonra çevrilir).
export const kapanisBirakmalari = (db: Db, olaylar: readonly number[]): Promise<{ olayId: number; konumId: number; partiId: number | null; statuId: number | null; miktar: string }[]> => db.sorgu(
  `SELECT "olayId", "konumId", "partiId", "statuId", sum(m)::text AS miktar FROM (
     SELECT o.id::float8 AS "olayId", y.konum AS "konumId", y.parti::int AS "partiId", y.statu AS "statuId", y.m
       FROM stok_tutan_olayi o, jsonb_array_elements_text(o.en_cok->'hareketler') x JOIN stok_hareketi h ON h.id = x::bigint
       CROSS JOIN LATERAL (VALUES (h.kaynak_konum_id, h.parti_id, h.kaynak_statu_id, CASE WHEN h.kaynak_kalite_durumu = 'red' THEN h.miktar ELSE 0 END),
                                  (h.hedef_konum_id, COALESCE(h.hedef_parti_id, h.parti_id), h.hedef_statu_id, CASE WHEN h.hedef_kalite_durumu = 'red' THEN -h.miktar ELSE 0 END)) AS y (konum, parti, statu, m)
      WHERE o.id = ANY($1::bigint[])) z
    GROUP BY 1, 2, 3, 4 HAVING sum(m) <> 0`, [[...olaylar]]);
