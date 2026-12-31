import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { aramaSade, basDeseni, icindeDeseni } from '#paylasilan/kayit-aramasi.ts';
import type { KaliteDurumu, KonumTuru, TeslimDurumu } from '#paylasilan/sozlesme/stok.ts';
import { EKSI_KAPANDI, SAYIM_DISI_KONUMLAR } from '../../kurallar.ts';
import { HATALI_PAYI_DEGIL_SQL, HATALI_TESLIMI_DEGIL_SQL, KULLANILABILIR_SQL, S, TAKIM_YERI_SQL, TESLIM_SECIMI } from '../ortak/sorgular.ts';
import { KARTLA_GIDER } from '../uretim-lotu/sorgular.ts';

// ---- Malzeme · Teslim (kart #1208) ----------------------------------------------------------------------------------------
// İstasyonun stok konumu: istasyondan kendiliğinden açılır; aynı istasyona eşzamanlı ikinci açılış satır döndürmez, çağıran okur.
export const istasyonKonumlari = (db: Db, istasyonIdler: readonly number[]): Promise<{ istasyonId: number; konumId: number; kod: string }[]> =>
  db.sorgu('SELECT istasyon_id AS "istasyonId", id AS "konumId", kod FROM stok_konum WHERE istasyon_id = ANY($1::int[])', [[...istasyonIdler]]);
export const istasyonKonumu = async (db: Db, istasyonId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [istasyonId]))?.id ?? null;
export const konumunIstasyonu = async (db: Db, konumId: number): Promise<number | null> =>
  (await db.tek<{ istasyonId: number | null }>('SELECT istasyon_id AS "istasyonId" FROM stok_konum WHERE id = $1', [konumId]))?.istasyonId ?? null;
// Konuma son giren hareket (malzeme, parti, statü ekseninde): kişi ve zaman. Geri alma giriş sayılmaz.
// Köken (soru 89, sepet süzgeci): giriş ve statü dönüşümü üretimdir (4728: sayım parçayı önceki istasyondan tek hareketle dönüştürerek
// çeker); başka yerden statüsüyle gelen transfer teslim alınandır. Yerini ve statüsünü değiştirmeyen hareket (lot numarası ya da kalite
// değişimi) giriş değildir: kişi, zaman ve köken, malın buraya önceki lotuyla son girişinden okunur (4750).
// Geri alınan ya da itirazla dönen parça da yeni giriş değildir: burada işlenmiş parça işlenmiş kalır, yeniden teslim edilebilir (5440).
export const konumaSonGirisler = (db: Db, konumId: number): Promise<{ malzemeId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; kisiId: number; zaman: string; koken: 'uretim' | 'teslim' }[]> => db.sorgu(
  `WITH RECURSIVE iade AS MATERIALIZED (
     SELECT hareket_id AS id FROM stok_teslim WHERE hedef_konum_id = $1 AND kaynak_kimligi LIKE 'itiraz:%' AND hareket_id IS NOT NULL
   ), son AS (
     SELECT DISTINCT ON (h.malzeme_id, COALESCE(h.hedef_parti_id, h.parti_id), h.hedef_statu_id, COALESCE(h.hedef_kalite_durumu, 'serbest')) h.*, COALESCE(h.hedef_parti_id, h.parti_id) AS son_parti_id, COALESCE(h.hedef_kalite_durumu, 'serbest') AS son_kalite
     FROM stok_hareketi h WHERE h.hedef_konum_id = $1 AND h.tur <> 'geri_alma' AND h.id NOT IN (SELECT id FROM iade)
     ORDER BY h.malzeme_id, COALESCE(h.hedef_parti_id, h.parti_id), h.hedef_statu_id, COALESCE(h.hedef_kalite_durumu, 'serbest'), h.zaman DESC, h.id DESC
   ), zincir AS (
     SELECT 0 AS derinlik, malzeme_id, son_parti_id, son_kalite, hedef_statu_id, id, zaman, kisi_id, parti_id, kaynak_konum_id, kaynak_statu_id, kaynak_kalite_durumu FROM son
     UNION ALL
     SELECT z.derinlik + 1, z.malzeme_id, z.son_parti_id, z.son_kalite, z.hedef_statu_id, o.id, o.zaman, o.kisi_id, o.parti_id, o.kaynak_konum_id, o.kaynak_statu_id, o.kaynak_kalite_durumu
       FROM zincir z CROSS JOIN LATERAL (
         SELECT h.* FROM stok_hareketi h
          WHERE h.hedef_konum_id = $1 AND h.tur <> 'geri_alma' AND h.id NOT IN (SELECT id FROM iade) AND h.malzeme_id = z.malzeme_id AND h.hedef_statu_id IS NOT DISTINCT FROM z.hedef_statu_id
            AND (h.hedef_parti_id = z.parti_id OR (h.hedef_parti_id IS NULL AND h.parti_id = z.parti_id) OR (z.parti_id IS NULL AND h.hedef_parti_id IS NULL AND h.parti_id IS NULL))
            AND COALESCE(h.hedef_kalite_durumu, 'serbest') = COALESCE(z.kaynak_kalite_durumu, 'serbest') AND (h.zaman, h.id) < (z.zaman, z.id)
          ORDER BY h.zaman DESC, h.id DESC LIMIT 1) o
      WHERE z.kaynak_konum_id = $1 AND z.kaynak_statu_id IS NOT DISTINCT FROM z.hedef_statu_id AND z.derinlik < 50
   )
   SELECT DISTINCT ON (malzeme_id, son_parti_id, hedef_statu_id, son_kalite) malzeme_id AS "malzemeId", son_parti_id::int AS "partiId", hedef_statu_id AS "statuId", son_kalite AS "kaliteDurumu", kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman,
     CASE WHEN kaynak_konum_id IS NULL OR kaynak_konum_id = $1 OR kaynak_statu_id IS DISTINCT FROM hedef_statu_id THEN 'uretim' ELSE 'teslim' END AS koken
   FROM zincir ORDER BY malzeme_id, son_parti_id, hedef_statu_id, son_kalite, derinlik DESC`, [konumId]);
export const istasyonKonumuAc = async (db: Db, k: { depoId: number; kod: string; ad: string; istasyonId: number }): Promise<number | null> =>
  (await db.tek<{ id: number }>(
    `INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) VALUES ($1, $2, 'istasyon', $3, $4)
     ON CONFLICT ON CONSTRAINT stok_konum_istasyon_tek DO NOTHING RETURNING id`, [k.depoId, k.kod, k.ad, k.istasyonId]))?.id ?? null;
export const teslimUclari = (db: Db, konumIdler: number[]): Promise<{ konumId: number; kod: string; ad: string | null; istasyonId: number | null; tur: KonumTuru; aktif: boolean }[]> =>
  konumIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    'SELECT id AS "konumId", kod, ad, istasyon_id AS "istasyonId", tur, aktif FROM stok_konum WHERE id = ANY($1::int[])', [konumIdler]);
// 4248 R: rota adımının yer seçicisi; verilen türlerdeki kullanımdaki konumlar, türe ve koda göre.
export const turdekiAktifKonumlar = (db: Db, turler: readonly string[]): Promise<{ id: number; kod: string; ad: string | null; tur: KonumTuru }[]> =>
  turler.length === 0 ? Promise.resolve([]) : db.sorgu(
    'SELECT id, kod, ad, tur FROM stok_konum WHERE aktif AND tur = ANY($1::text[]) ORDER BY array_position($1::text[], tur), kod, id', [[...turler]]);
// Kullanımdaki sevkiyat konumları; alanId Fabrika Haritası'nda çizili alanıdır, çizilmemişse null ve sonda.
export const sevkiyatKonumlari = (db: Db): Promise<{ id: number; kod: string; ad: string | null; alanId: number | null }[]> =>
  db.sorgu("SELECT id, kod, ad, atolye_alan_id AS \"alanId\" FROM stok_konum WHERE aktif AND tur = 'sevkiyat' ORDER BY atolye_alan_id IS NULL, kod, id");
// İstek seçicisi: depo konumlarındaki (raf, kabul, zemin) kullanılabilir ve statülü miktar.
export const istekStoklari = (db: Db, malzemeIdler: number[]): Promise<{ malzemeId: number; statuId: number | null; miktar: string }[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT b.malzeme_id AS "malzemeId", b.statu_id AS "statuId", sum(b.miktar)::text AS miktar
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = ANY($1::int[]) AND k.tur IN ('raf_gozu', 'kabul', 'depo_zemini') AND b.miktar > 0 AND b.${KULLANILABILIR_SQL}
      GROUP BY b.malzeme_id, b.statu_id ORDER BY b.malzeme_id, b.statu_id NULLS FIRST`, [malzemeIdler]);
// 4746: depoda durup kalite kararı bekleyen (verilemeyen) miktar, malzeme başına.
export const depodakiKararBekleyen = (db: Db, malzemeIdler: readonly number[]): Promise<{ malzemeId: number; miktar: string }[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT b.malzeme_id AS "malzemeId", sum(b.miktar)::text AS miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = ANY($1::int[]) AND k.tur <> 'istasyon' AND NOT k.firma_yeri AND b.miktar > 0 AND b.kalite_durumu = 'karar_bekliyor' AND ${HATALI_PAYI_DEGIL_SQL('b')}
      GROUP BY b.malzeme_id ORDER BY b.malzeme_id`, [[...malzemeIdler]]);

export interface TeslimHam {
  id: number; no: string; kaynakKimligi: string; malzemeId: number; miktar: string; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; kaynakKonumId: number; hedefKonumId: number;
  uretimEmriId: number | null; istekId: number | null; aciklama: string | null; durum: TeslimDurumu; alinan: string | null; redNedeni: string | null; hareketId: number | null;
  gonderenKisiId: number; kapatanKisiId: number | null; aliciKisiId: number | null; gonderim: string; kapanis: string | null; surum: number;
  okutarak: boolean; itirazSonu: string | null; itirazNedeni: string | null; itirazKisiId: number | null; itirazZamani: string | null; iadeTeslimId: number | null;
  // Teslimin bağlandığı emir adımı (142 a; 4475 seçilen adım); emirsiz ya da istasyon dışı teslimde null.
  isEmriId: number | null;
}
export const teslimAc = async (db: Db, t: {
  no: string; kaynakKimligi: string; malzemeId: number; miktar: string; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu;
  kaynakKonumId: number; hedefKonumId: number; uretimEmriId: number | null; isEmriId: number | null; istekId: number | null; aciklama: string | null; gonderenKisiId: number;
  aliciKisiId?: number | null; itirazSonu?: string | null;
}): Promise<number | null> =>
  (await db.tek<{ id: number }>(
    `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, statu_id, kaynak_konum_id, hedef_konum_id, uretim_emri_id, istek_id, aciklama, gonderen_kisi_id,
       kalite_durumu, is_emri_id, alici_kisi_id, okutarak, itiraz_sonu)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::timestamptz IS NOT NULL, $16::timestamptz)
     ON CONFLICT ON CONSTRAINT stok_teslim_kaynak_tek DO NOTHING RETURNING id`,
    [t.no, t.kaynakKimligi, t.malzemeId, t.miktar, t.partiId, t.statuId, t.kaynakKonumId, t.hedefKonumId, t.uretimEmriId, t.istekId, t.aciklama, t.gonderenKisiId,
      t.kaliteDurumu, t.isEmriId, t.aliciKisiId ?? null, t.itirazSonu ?? null]))?.id ?? null;
export const teslimBul = (db: Db, id: number, kilit = false): Promise<TeslimHam | null> => db.tek(`${TESLIM_SECIMI} WHERE t.id = $1${kilit ? ' FOR UPDATE OF t' : ''}`, [id]);
// 4404 D4: elle yazılan belge no (TS-000124); büyük-küçük harf okuyucuya göre değişir.
export const teslimNoyla = (db: Db, no: string): Promise<TeslimHam | null> => db.tek(`${TESLIM_SECIMI} WHERE t.no = upper($1)`, [no]);
// 4404 R1: kapanmış etiketin ardından aynı emrin aynı malzeme ve partisiyle açılan en son teslim (iptal sayılmaz); parça şimdi oradadır.
export const sonrakiTeslim = (db: Db, t: { id: number; uretimEmriId: number; malzemeId: number; partiId: number | null }): Promise<TeslimHam | null> =>
  db.tek(`${TESLIM_SECIMI} WHERE t.uretim_emri_id = $1 AND t.malzeme_id = $2 AND t.parti_id IS NOT DISTINCT FROM $3 AND t.id > $4 AND t.durum <> 'iptal'
    ORDER BY t.id DESC LIMIT 1`, [t.uretimEmriId, t.malzemeId, t.partiId, t.id]);
// 4404 D6: kartın malzeme akışı; emrin teslimleri gönderim sırasıyla, başka kartların lot partileri dışarıda. sinir + 1 okunur (sınır aşıldı mı).
export const emrinTeslimZinciri = (db: Db, uretimEmriId: number, haricPartiler: readonly number[], sinir: number): Promise<TeslimHam[]> =>
  db.sorgu(`${TESLIM_SECIMI} WHERE t.uretim_emri_id = $1 AND (t.parti_id IS NULL OR NOT (t.parti_id = ANY($2::int[]))) ORDER BY t.gonderim, t.id LIMIT $3`,
    [uretimEmriId, haricPartiler, sinir + 1]);
export const teslimKaynaktan = (db: Db, kaynakKimligi: string): Promise<TeslimHam | null> => db.tek(`${TESLIM_SECIMI} WHERE t.kaynak_kimligi = $1`, [kaynakKimligi]);
// Adında verilen sözcük geçen konumlar (istasyon konumu sayılmaz); tam ad eşleşmesini Türkçe harf kuralıyla çağıran yapar.
export const adiGecenKonumlar = (db: Db, sozcuk: string): Promise<{ id: number; kod: string; ad: string; tur: KonumTuru }[]> =>
  db.sorgu(`SELECT id, kod, ad, tur FROM stok_konum WHERE aktif AND tur NOT IN ('istasyon', ${TAKIM_YERI_SQL}) AND ${S('ad')} LIKE $1 ORDER BY id`, [icindeDeseni(sozcuk)]);
// Teslim hedefi olabilen depo konumları: rafsız depo alanları (kabul, depo zemini); raf gözüne yerleştirme depo işidir.
export interface TeslimDepoKonumu { id: number; kod: string; ad: string | null; tur: 'kabul' | 'depo_zemini' }
export const teslimDepoKonumlari = (db: Db): Promise<TeslimDepoKonumu[]> =>
  db.sorgu("SELECT id, kod, ad, tur FROM stok_konum WHERE aktif AND tur IN ('kabul', 'depo_zemini') ORDER BY kod");
// 4604 D4: mal kabul alanı Fabrika Haritası'ndaki kabul alanının konumudur (KABUL bağlıysa o, değilse en eski alanınki).
export const haritaKabulKonumu = async (db: Db): Promise<number | null> =>
  (await db.tek<{ id: number }>(`SELECT id FROM stok_konum WHERE aktif AND tur = 'kabul' AND atolye_alan_id IS NOT NULL
     ORDER BY (kod = 'KABUL') DESC, atolye_alan_id, id LIMIT 1`))?.id ?? null;
// Depo dışından bırakılan malın düştüğü yer (Soru 133) ve mal kabul dışı yedek akışlar: önce haritadaki kabul alanı, yoksa KABUL.
export const ilkKabulKonumu = async (db: Db): Promise<number | null> =>
  (await db.tek<{ id: number }>(`SELECT id FROM stok_konum WHERE aktif AND tur = 'kabul'
     ORDER BY (atolye_alan_id IS NULL), (kod = 'KABUL') DESC, atolye_alan_id, kod, id LIMIT 1`))?.id ?? null;
// 4604 D4: haritadaki karantina alanının konumu önce; elle açılmış karantina konumu yedektir.
export const ilkKarantinaKonumu = async (db: Db): Promise<number | null> =>
  (await db.tek<{ id: number }>("SELECT id FROM stok_konum WHERE aktif AND tur = 'karantina' ORDER BY (atolye_alan_id IS NULL), kod, id LIMIT 1"))?.id ?? null;
// Yolda süresi dolan, okutarak alınmamış teslimler; çoklu çalışan iş aynı satırı iki kez iptal etmesin diye kilitli ve atlamalı.
export const suresiDolanTeslimler = (db: Db, dakika: number): Promise<TeslimHam[]> =>
  db.sorgu(`${TESLIM_SECIMI} WHERE t.durum = 'yolda' AND NOT t.okutarak AND t.gonderim + $1 * interval '1 minute' < now()
    ORDER BY t.gonderim, t.id LIMIT 200 FOR UPDATE OF t SKIP LOCKED`, [dakika]);
// Son dakikalarda alınmadan ya da eksik alınarak kapanan, işi olan lotlu teslimler; iş ve malzeme başına bir satır.
export const kaynagindaKalanTeslimler = (db: Db, dakika: number): Promise<{ uretimEmriId: number; malzemeId: number; kisiId: number }[]> =>
  db.sorgu(`SELECT uretim_emri_id AS "uretimEmriId", malzeme_id AS "malzemeId", max(kapatan_kisi_id) AS "kisiId" FROM stok_teslim t
             WHERE kapanis > now() - $1 * interval '1 minute' AND uretim_emri_id IS NOT NULL AND parti_id IS NOT NULL AND (durum IN ('iptal', 'red') OR alinan < miktar) AND ${HATALI_TESLIMI_DEGIL_SQL('t')}
             GROUP BY 1, 2 ORDER BY 2, 1`, [dakika]);
// Son dakikalarda istasyonda kabul ya da reddedilen partiler, kararı yazanla.
export const kararVerilenPartiler = (db: Db, dakika: number): Promise<{ partiId: number; kisiId: number }[]> =>
  db.sorgu(`SELECT h.parti_id::int AS "partiId", max(h.kisi_id)::int AS "kisiId" FROM stok_hareketi h JOIN stok_konum k ON k.id = h.hedef_konum_id AND k.tur IN ('istasyon', 'ara_alan')
             WHERE h.zaman > now() - $1 * interval '1 minute' AND h.tur = 'transfer' AND h.parti_id IS NOT NULL AND h.hedef_konum_id = h.kaynak_konum_id
               AND (h.kaynak_kalite_durumu = 'karar_bekliyor' AND h.hedef_kalite_durumu = 'red' OR h.kaynak_kalite_durumu IN ('karar_bekliyor', 'red') AND h.hedef_kalite_durumu IN ('serbest', 'sartli')) GROUP BY 1 ORDER BY 1`, [dakika]);
export const teslimAraAlanlari = (db: Db): Promise<{ id: number; kod: string; ad: string | null }[]> =>
  db.sorgu("SELECT id, kod, ad FROM stok_konum WHERE aktif AND tur = 'ara_alan' ORDER BY kod");
export const konumdakiPartiler = async (db: Db, malzemeId: number, konumId: number, statuId: number | null, kalite: KaliteDurumu = 'serbest'): Promise<(number | null)[]> =>
  (await db.sorgu<{ partiId: number | null }>(
    `SELECT parti_id AS "partiId" FROM stok_bakiye b WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT DISTINCT FROM $3 AND kalite_durumu = $4 AND ${HATALI_PAYI_DEGIL_SQL('b')} ORDER BY ilk_giris, id`,
    [malzemeId, konumId, statuId, kalite])).map((r) => r.partiId);
// 1229 a: konumda bir malzemenin tek statü ve kalitedeki partileri (lotsuz dahil), en eski giriş önce; yoldaki teslime ayrılan düşülür.
export const konumdakiPartiMiktarlari = (db: Db, malzemeId: number, konumId: number, statuId: number | null, kalite: KaliteDurumu): Promise<{ partiId: number | null; serbest: string }[]> =>
  db.sorgu(
    `SELECT b.parti_id AS "partiId", (b.miktar - COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id
              AND t.malzeme_id = b.malzeme_id AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0))::text AS serbest
       FROM stok_bakiye b WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.statu_id IS NOT DISTINCT FROM $3 AND b.kalite_durumu = $4 AND b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')}
      ORDER BY b.ilk_giris, b.id`, [malzemeId, konumId, statuId, kalite]);
export const teslimVarMi = async (db: Db, id: number): Promise<boolean> => (await db.tek('SELECT 1 FROM stok_teslim WHERE id = $1', [id])) !== null;
// Gelenler: yoldaki teslimler; hedefIstasyonlar null ise bütün istasyonlar, depoDahil ise istasyon olmayan hedefler de.
// enYeni verilirse o kadar satır en yeniden başlar (Depo işleri); yoksa en eski önce (teslim kutusu).
// once verilirse sınıra bu istasyonlara gelen ve kişinin adına yazılan önce girer (5350); dönen sıra değişmez.
export const yoldakiGelenler = (db: Db, hedefIstasyonlar: number[] | null, depoDahil: boolean, enYeni?: number, once?: { istasyonlar: number[]; kisiId: number }): Promise<TeslimHam[]> => {
  const sira = (a: string): string => (enYeni === undefined ? `${a}.gonderim, ${a}.id` : `${a}.gonderim DESC, ${a}.id DESC`);
  return db.sorgu(`${TESLIM_SECIMI} WHERE t.id IN (
      SELECT g.id FROM stok_teslim g JOIN stok_konum h ON h.id = g.hedef_konum_id
       WHERE g.durum = 'yolda' AND ((h.istasyon_id IS NOT NULL AND ($1::int[] IS NULL OR h.istasyon_id = ANY($1::int[]))) OR ($2 AND h.istasyon_id IS NULL))
       ORDER BY (h.istasyon_id = ANY($4::int[]) OR g.alici_kisi_id = $5::int) IS TRUE DESC, ${sira('g')} LIMIT $3)
    ORDER BY ${sira('t')}`, [hedefIstasyonlar, depoDahil, enYeni ?? 100, once?.istasyonlar ?? null, once?.kisiId ?? null]);
};
// Bir ucu kapsamdaki istasyonda olan onaysız teslimler, itiraz süresi bitmemiş (soru 96 b, telafi 3): okutarak alınan kaynak tarafa,
// bırakılan hedef tarafa düşer (Soru 133); kişinin kendi kapattığı görünmez. null ise bütün istasyonlar.
export const okutarakAlinanlar = (db: Db, istasyonlar: number[] | null, kisiId: number): Promise<TeslimHam[]> =>
  db.sorgu(`${TESLIM_SECIMI} JOIN stok_konum k ON k.id = t.kaynak_konum_id JOIN stok_konum h ON h.id = t.hedef_konum_id
    WHERE t.okutarak AND t.durum = 'teslim' AND t.itiraz_nedeni IS NULL AND t.itiraz_sonu > now() AND t.kapatan_kisi_id IS DISTINCT FROM $2
      AND (k.istasyon_id IS NOT NULL OR h.istasyon_id IS NOT NULL)
      AND ($1::int[] IS NULL OR k.istasyon_id = ANY($1::int[]) OR h.istasyon_id = ANY($1::int[]))
    ORDER BY t.kapanis DESC, t.id DESC LIMIT 50`, [istasyonlar, kisiId]);
// İtiraz yalnız bir kez ve süre içinde yazılır; geri alma yapmaz, iade teslimi ayrıca bağlanır.
export const itirazYaz = (db: Db, id: number, surum: number, k: { neden: string; kisiId: number }): Promise<{ id: number } | null> =>
  db.tek(
    `UPDATE stok_teslim SET itiraz_nedeni = $3, itiraz_kisi_id = $4, itiraz_zamani = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 AND okutarak AND durum = 'teslim' AND itiraz_nedeni IS NULL AND itiraz_sonu > now() RETURNING id`,
    [id, surum, k.neden, k.kisiId]);
export const iadeBagla = (db: Db, id: number, iadeTeslimId: number): Promise<unknown> =>
  db.sorgu('UPDATE stok_teslim SET iade_teslim_id = $2 WHERE id = $1 AND iade_teslim_id IS NULL', [id, iadeTeslimId]);
// Yoldaki, sonradan kapanan çok olsa da sınırın dışında kalmaz: gönderen geri çekebileceğini hep görür (5350).
export const gonderdiklerim = (db: Db, kisiId: number): Promise<TeslimHam[]> =>
  db.sorgu(`${TESLIM_SECIMI} WHERE t.id IN (
      SELECT g.id FROM stok_teslim g WHERE g.gonderen_kisi_id = $1 AND (g.durum = 'yolda' OR g.kapanis > now() - interval '7 days')
       ORDER BY (g.durum = 'yolda') DESC, g.gonderim DESC, g.id DESC LIMIT 50)
    ORDER BY t.gonderim DESC, t.id DESC`, [kisiId]);
// Son yaptıklarım (3085): kişinin bugün (tesis saat diliminde) gönderdiği teslimler ve yaptığı taşımalar, yeniden eskiye. Sınır yalnız cevabı korur; bir
// günün işi ona ulaşmaz.
// Teslimin kabulünde yazılan hareket teslim satırıdır, taşıma sayılmaz; aynı yerde statü dönüşümü taşıma değildir.
export interface SonIslemHam {
  tur: 'teslim' | 'tasima'; id: number; no: string | null; malzemeId: number; lotNo: string | null; miktar: string; hedefKonumId: number;
  kaynakKonumId: number | null; uretimEmriId: number | null; okutarak: boolean; aliciKisiId: number | null; durum: 'yapildi' | TeslimDurumu; redNedeni: string | null; zaman: string; surum: number | null;
}
export const sonIslemlerim = (db: Db, kisiId: number): Promise<SonIslemHam[]> =>
  db.sorgu(`SELECT tur, id, no, "malzemeId", "lotNo", miktar, "hedefKonumId", "kaynakKonumId", "uretimEmriId", okutarak, "aliciKisiId", durum, "redNedeni", ${zamanMetni('z')} AS zaman, surum FROM (
      SELECT 'teslim' AS tur, t.id::int AS id, t.no, t.malzeme_id AS "malzemeId", p.lot_no AS "lotNo", t.miktar::text AS miktar, t.hedef_konum_id AS "hedefKonumId",
             t.kaynak_konum_id AS "kaynakKonumId", t.uretim_emri_id AS "uretimEmriId", t.okutarak, t.alici_kisi_id AS "aliciKisiId", t.durum, t.red_nedeni AS "redNedeni", t.gonderim AS z, t.surum
        FROM stok_teslim t LEFT JOIN stok_parti p ON p.id = t.parti_id
       WHERE t.gonderen_kisi_id = $1 AND t.gonderim >= current_date
      UNION ALL
      SELECT 'tasima', h.id::int, NULL, h.malzeme_id, p.lot_no, h.miktar::text, h.hedef_konum_id, h.kaynak_konum_id, NULL, false, NULL, 'yapildi', NULL, h.zaman, NULL
        FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = h.parti_id
       WHERE h.kisi_id = $1 AND h.tur = 'transfer' AND h.zaman >= current_date AND h.kaynak_konum_id IS DISTINCT FROM h.hedef_konum_id
         AND NOT EXISTS (SELECT 1 FROM stok_teslim t WHERE t.hareket_id = h.id)
    ) x ORDER BY z DESC, tur, id DESC LIMIT 200`, [kisiId]);
export const teslimKapat = (db: Db, id: number, surum: number, k: { durum: 'teslim' | 'red' | 'iptal'; alinan: string | null; redNedeni: string | null; hareketId: number | null; kisiId: number }): Promise<{ id: number } | null> =>
  db.tek(
    `UPDATE stok_teslim SET durum = $3, alinan = $4, red_nedeni = $5, hareket_id = $6, kapatan_kisi_id = $7, kapanis = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 AND durum = 'yolda' RETURNING id`,
    [id, surum, k.durum, k.alinan, k.redNedeni, k.hareketId, k.kisiId]);
// Kapanan teslime neden notu: red nedeni yalnız reddin alanıdır (stok_teslim_red_tutarli), iptalin nedeni açıklamaya yazılır.
export const teslimeNotYaz = (db: Db, id: number, not: string): Promise<unknown> =>
  db.sorgu("UPDATE stok_teslim SET aciklama = left($2 || coalesce(' · ' || aciklama, ''), 200) WHERE id = $1", [id, not]);
// Kaynaktaki yoldaki teslimler (kart #1410): gönderim ve kullanım bunları düşerek serbest miktarı bulur.
export const yoldaAyrilan = async (db: Db, malzemeId: number, konumId: number, partiId: number | null, statuId: number | null, kalite: KaliteDurumu = 'serbest'): Promise<string> =>
  (await db.tek<{ m: string }>(`SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_teslim WHERE durum = 'yolda' AND kaynak_konum_id = $2 AND malzeme_id = $1
    AND parti_id IS NOT DISTINCT FROM $3 AND statu_id IS NOT DISTINCT FROM $4 AND kalite_durumu = $5`, [malzemeId, konumId, partiId, statuId, kalite]))!.m;
export const konumdakiYoldaAyrilanlar = (db: Db, konumId: number): Promise<{ malzemeId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }[]> =>
  db.sorgu(`SELECT malzeme_id AS "malzemeId", parti_id AS "partiId", statu_id AS "statuId", kalite_durumu AS "kaliteDurumu", sum(miktar)::text AS miktar FROM stok_teslim
    WHERE durum = 'yolda' AND kaynak_konum_id = $1 GROUP BY malzeme_id, parti_id, statu_id, kalite_durumu`, [konumId]);
export const konumlardakiYoldaAyrilanlar = (db: Db, malzemeId: number, konumIdler: number[]): Promise<{ konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }[]> =>
  konumIdler.length === 0 ? Promise.resolve([]) : db.sorgu(`SELECT kaynak_konum_id AS "konumId", parti_id AS "partiId", statu_id AS "statuId", kalite_durumu AS "kaliteDurumu", sum(miktar)::text AS miktar
    FROM stok_teslim WHERE durum = 'yolda' AND malzeme_id = $1 AND kaynak_konum_id = ANY($2::int[]) GROUP BY kaynak_konum_id, parti_id, statu_id, kalite_durumu`, [malzemeId, konumIdler]);
// Başkasının sepetindeki miktar (1338 a, 1342 a): yalnız etiket içindir, stok ayırmaz; kişinin kendi satırı gelmez.
export const baskaSepetlerdekiler = (db: Db, konumIdler: number[], haricKisiId: number): Promise<{ konumId: number; malzemeId: number; partiId: number | null; kisiId: number; miktar: string }[]> =>
  konumIdler.length === 0 ? Promise.resolve([]) : db.sorgu(`SELECT kaynak_konum_id AS "konumId", malzeme_id AS "malzemeId", parti_id AS "partiId", kisi_id AS "kisiId", sum(miktar)::text AS miktar
    FROM stok_sepet_satiri WHERE kaynak_konum_id = ANY($1::int[]) AND kisi_id <> $2 GROUP BY kaynak_konum_id, malzeme_id, parti_id, kisi_id ORDER BY kisi_id`, [konumIdler, haricKisiId]);
// Raf etiketi (RAF:<kod>) rafı kodla bulur; kapalı raf okunmaz. Kod depolar arasında tekrar ederse etiket rafı ayırt etmez, null döner.
export const rafKoduyla = async (db: Db, kod: string): Promise<{ id: number; kod: string } | null> => {
  const r = await db.sorgu<{ id: number; kod: string }>('SELECT id, kod FROM stok_raf WHERE aktif AND kod = upper($1) ORDER BY id LIMIT 2', [kod]);
  return r.length === 1 ? r[0]! : null;
};
export const hareketinTeslimi = (db: Db, hareketId: number): Promise<{ id: number; no: string } | null> =>
  db.tek("SELECT id, no FROM stok_teslim WHERE hareket_id = $1 AND durum = 'teslim'", [hareketId]);
// 5280: teslim alınırken, alınmadan sayıldığı yere lotuyla dönen parça (eksi kapanışının taşıması), yer yer. Kapanışın hâl çeviren öteki
// hareketleri sayıldığı yerde kalır.
const SAYILDIGI_YERE_DONEN = (kosul: string): string => `SELECT k.id AS "konumId", k.kod AS yer, h.kaynak_statu_id AS "statuId", sum(h.miktar)::text AS miktar
     FROM stok_teslim t JOIN stok_hareketi h ON h.malzeme_id = t.malzeme_id AND h.tur = 'transfer' AND h.kaynak_konum_id = t.hedef_konum_id AND h.hedef_konum_id <> h.kaynak_konum_id
          AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id AND starts_with(h.aciklama, 'Teslim ' || t.no || ' ' || $1)
     JOIN stok_konum k ON k.id = h.hedef_konum_id
    WHERE NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) AND ${kosul} GROUP BY k.id, k.kod, h.kaynak_statu_id ORDER BY k.kod`;
export interface DonenHam { konumId: number; yer: string; statuId: number | null; miktar: string }
export const teslimdenDonen = (db: Db, teslimNo: string): Promise<DonenHam[]> => db.sorgu(SAYILDIGI_YERE_DONEN('t.no = $2'), [EKSI_KAPANDI, teslimNo]);
// Satırdaki teslimin dönenleri; geri alınmış teslimin dönenini satırdaki öteki teslim karşılamıştır, onunki de sayılır.
export const satirdanDonen = (db: Db, a: { hareketId: number; malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string }): Promise<DonenHam[]> =>
  db.sorgu(SAYILDIGI_YERE_DONEN(`t.malzeme_id = $3 AND t.hedef_konum_id = $4 AND (t.hareket_id = $2 OR (t.durum = 'iptal' AND t.hareket_id IS NOT NULL))
      AND h.parti_id IS NOT DISTINCT FROM $5::int AND h.kaynak_statu_id IS NOT DISTINCT FROM $6::int AND COALESCE(h.kaynak_kalite_durumu, 'serbest') = $7`),
  [EKSI_KAPANDI, a.hareketId, a.malzemeId, a.konumId, a.partiId, a.statuId, a.kaliteDurumu]);
// Teslimden sonra aynı satırdan teslimin çıktığı yere geri gönderilen; yoldaki de gönderilmiştir.
export const cikisYerineGonderilen = async (db: Db, a: { hareketId: number; malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string }): Promise<string> => (await db.tek<{ m: string }>(
  `SELECT COALESCE(sum(COALESCE(h.miktar, g.miktar)), 0)::text AS m FROM stok_teslim t JOIN stok_teslim g ON g.kaynak_konum_id = t.hedef_konum_id AND g.hedef_konum_id = t.kaynak_konum_id
     LEFT JOIN stok_hareketi h ON h.id = g.hareket_id
    WHERE t.hareket_id = $1 AND (g.durum = 'yolda' OR (g.durum = 'teslim' AND h.id > t.hareket_id)) AND g.malzeme_id = $2 AND g.kaynak_konum_id = $3 AND g.parti_id IS NOT DISTINCT FROM $4::int
      AND g.statu_id IS NOT DISTINCT FROM $5::int AND g.kalite_durumu = $6`, [a.hareketId, a.malzemeId, a.konumId, a.partiId, a.statuId, a.kaliteDurumu]))!.m;
// 5007: eksi kapanışı çıkışı geri alıp yeniden yazar; geri alma aynı işlemde, çıkıştan önceki son satırdır. Zincir yazılmış ilk çıkışa iner. Onu sayım
// yazmadıysa (akışı ve iş emri adımı yoktur) kişi elle yazmıştır.
const AYNI_ISLEMDE = (hareket: string, tur: string, y: string): string => `stok_hareket_fisi_satiri hs JOIN stok_hareket_fisi hf ON hf.id = hs.fis_id
  JOIN stok_hareket_fisi yf ON yf.islem_kimligi = hf.islem_kimligi AND yf.tur = '${tur}' JOIN stok_hareket_fisi_satiri ys ON ys.fis_id = yf.id JOIN stok_hareketi ${y} ON ${y}.id = ys.hareket_id
  WHERE hs.hareket_id = ${hareket}.id AND ${y}.malzeme_id = ${hareket}.malzeme_id`;
const GERI_ALDIGI = (c: string): string => `(SELECT ga.id, ga.geri_alinan_id FROM ${AYNI_ISLEMDE(c, 'geri_alma', 'ga')} AND ga.id < ${c}.id AND ga.uretim_emri_id IS NOT DISTINCT FROM ${c}.uretim_emri_id
  AND ga.hedef_konum_id = ${c}.kaynak_konum_id AND ga.hedef_statu_id IS NOT DISTINCT FROM ${c}.kaynak_statu_id
  AND COALESCE(ga.hedef_kalite_durumu, 'serbest') = COALESCE(${c}.kaynak_kalite_durumu, 'serbest') ORDER BY ga.id DESC LIMIT 1)`;
const ELLE_CIKIS = (h: string): string => `(${h}.tur = 'cikis' AND ${h}.is_emri_id IS NULL AND (WITH RECURSIVE z (id, derinlik) AS (
    SELECT ${h}.id, 0 UNION ALL SELECT g.geri_alinan_id, z.derinlik + 1 FROM z JOIN stok_hareketi c ON c.id = z.id CROSS JOIN LATERAL ${GERI_ALDIGI('c')} g)
  SELECT f.akis IS NULL FROM z JOIN stok_hareket_fisi_satiri s ON s.hareket_id = z.id JOIN stok_hareket_fisi f ON f.id = s.fis_id ORDER BY z.derinlik DESC LIMIT 1))`;
// Elle yazılmış çıkışın kapanışında yazılan hareketler: çıkışın kendisi ve lotu onun yerine getiren taşıma. duruyor: çıkış geri alınmamış.
export const elleCikisKapanislari = (db: Db, idler: readonly number[]): Promise<{ id: number; cikisId: number; duruyor: boolean }[]> => (idler.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT h.id::int AS id, c.id::int AS "cikisId", NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = c.id) AS duruyor
     FROM stok_hareketi h CROSS JOIN LATERAL (
       SELECT h.id WHERE h.tur = 'cikis'
       UNION ALL
       (SELECT y.id FROM ${AYNI_ISLEMDE('h', 'cikis', 'y')} AND h.tur = 'transfer' AND y.id > h.id AND y.parti_id = h.parti_id AND y.kaynak_konum_id = h.hedef_konum_id
           AND y.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id AND (SELECT g.id FROM ${GERI_ALDIGI('y')} g) < h.id
         ORDER BY y.id LIMIT 1)) k JOIN stok_hareketi c ON c.id = k.id
    WHERE h.id = ANY($1::bigint[]) AND ${ELLE_CIKIS('c')}`, [[...idler]]));
// 5007: satırdaki parçayı üretimde kullanan emirler (statüsü değişen ya da çıkan, geri dönen düşülmüş), son kullanan önce. Başka yere taşınan
// sayılmaz; kişinin elle yazdığı çıkış ayrı satırdır (elle).
export const satirdanSayanlar = (
  db: Db, a: { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string; emirler: readonly number[] },
): Promise<{ uretimEmriId: number; miktar: string; elle: boolean }[]> => db.sorgu(
  `SELECT x.emir AS "uretimEmriId", x.elle, sum(x.miktar)::text AS miktar FROM (
     SELECT h.uretim_emri_id AS emir, h.id, h.miktar, ${ELLE_CIKIS('h')} IS TRUE AS elle FROM stok_hareketi h
      WHERE h.uretim_emri_id = ANY($6::int[]) AND h.malzeme_id = $1 AND h.kaynak_konum_id = $2 AND h.parti_id IS NOT DISTINCT FROM $3::int AND h.kaynak_statu_id IS NOT DISTINCT FROM $4::int
        AND COALESCE(h.kaynak_kalite_durumu, 'serbest') = $5 AND (h.hedef_konum_id IS NULL OR h.hedef_statu_id IS DISTINCT FROM h.kaynak_statu_id)
     UNION ALL
     SELECT h.uretim_emri_id, h.id, -h.miktar, EXISTS (SELECT 1 FROM stok_hareketi e WHERE e.id = h.geri_alinan_id AND ${ELLE_CIKIS('e')}) FROM stok_hareketi h
      WHERE h.uretim_emri_id = ANY($6::int[]) AND h.malzeme_id = $1 AND h.hedef_konum_id = $2 AND h.parti_id IS NOT DISTINCT FROM $3::int AND h.hedef_statu_id IS NOT DISTINCT FROM $4::int
        AND COALESCE(h.hedef_kalite_durumu, 'serbest') = $5 AND (h.kaynak_konum_id IS NULL OR h.hedef_statu_id IS DISTINCT FROM h.kaynak_statu_id)) x
    GROUP BY x.emir, x.elle HAVING sum(x.miktar) > 0 ORDER BY max(x.id) DESC`, [a.malzemeId, a.konumId, a.partiId, a.statuId, a.kaliteDurumu, [...a.emirler]]);
// Teslimin stok hareketi geri alınınca teslim iptal sayılır (kart #1410): hareket bağı iz için kalır, alınan boşalır.
export const teslimGeriAlindi = (db: Db, hareketId: number, kisiId: number): Promise<{ id: number; istekId: number | null } | null> =>
  db.tek(`UPDATE stok_teslim SET durum = 'iptal', alinan = NULL, kapatan_kisi_id = $2, kapanis = now(), surum = surum + 1
    WHERE hareket_id = $1 AND durum = 'teslim' RETURNING id, istek_id AS "istekId"`, [hareketId, kisiId]);
export const yoldakiTeslimSayisi = async (db: Db, hedefIstasyonlar: number[] | null, depoDahil: boolean): Promise<number> =>
  (await db.tek<{ n: number }>(`SELECT count(*)::int AS n FROM stok_teslim t JOIN stok_konum h ON h.id = t.hedef_konum_id
    WHERE t.durum = 'yolda' AND ((h.istasyon_id IS NOT NULL AND ($1::int[] IS NULL OR h.istasyon_id = ANY($1::int[]))) OR ($2 AND h.istasyon_id IS NULL))`, [hedefIstasyonlar, depoDahil]))?.n ?? 0;

// ---- Yerleşim ---------------------------------------------------------------------------------------------------------------
export interface YerlesimHam { sayim_suresi_gun: number; bina_x0: string; bina_x1: string; bina_z0: string; bina_z1: string; kabul_x: string; kabul_z: string; kabul_genislik: string; kabul_derinlik: string; kare_boyu: string; fason_x: string; fason_z: string; fason_aci: 0 | 90 | 180 | 270; surum: number }
export const yerlesim = (db: Db, depoId: number): Promise<YerlesimHam | null> => db.tek('SELECT * FROM stok_depo_yerlesimi WHERE depo_id = $1', [depoId]);
export const depoBul = (db: Db, id: number): Promise<{ id: number; kod: string; ad: string } | null> => db.tek('SELECT id, kod, ad FROM stok_depo WHERE id = $1', [id]);
export const depoAdiYaz = (db: Db, id: number, ad: string): Promise<unknown[]> => db.sorgu('UPDATE stok_depo SET ad = $2, surum = surum + 1 WHERE id = $1 AND ad <> $2 RETURNING id', [id, ad]);
export const yerlesimGuncelle = (db: Db, depoId: number, surum: number, y: { bina: { x0: number; x1: number; z0: number; z1: number }; kabul: { x: number; z: number; genislik: number; derinlik: number }; kareBoyu: number; sayimSuresiGun: number; fason: { x: number; z: number; aci: number } }): Promise<{ depo_id: number } | null> =>
  db.tek(`UPDATE stok_depo_yerlesimi SET bina_x0 = $3, bina_x1 = $4, bina_z0 = $5, bina_z1 = $6, kabul_x = $7, kabul_z = $8, kabul_genislik = $9, kabul_derinlik = $10,
      kare_boyu = $11, fason_x = $12, fason_z = $13, fason_aci = $14, sayim_suresi_gun = $15, surum = surum + 1 WHERE depo_id = $1 AND surum = $2 RETURNING depo_id`,
    [depoId, surum, y.bina.x0, y.bina.x1, y.bina.z0, y.bina.z1, y.kabul.x, y.kabul.z, y.kabul.genislik, y.kabul.derinlik, y.kareBoyu, y.fason.x, y.fason.z, y.fason.aci, y.sayimSuresiGun]);
export const yerlesimVarMi = async (db: Db, depoId: number): Promise<boolean> => (await db.tek('SELECT 1 FROM stok_depo_yerlesimi WHERE depo_id = $1', [depoId])) !== null;
export const rafYeriYaz = (db: Db, id: number, y: { xM: number; zM: number; aci: number; onYuzTers: boolean }): Promise<unknown[]> =>
  db.sorgu('UPDATE stok_raf SET x_m = $2, z_m = $3, aci = $4, on_yuz_ters = $5 WHERE id = $1 RETURNING id', [id, y.xM, y.zM, y.aci, y.onYuzTers]);
export interface YerlesimRafHam { id: number; surum: number; kod: string; tur: 'palet' | 'celik' | 'konsol' | 'zemin'; numaralama: 'sirali' | 'tek' | 'cift'; ilkBolme: number; bolmeSayisi: number; katSayisi: number; bolmeGenislikM: string; derinlikM: string; katAraligiM: string; xM: string; zM: string; aci: 0 | 90 | 180 | 270; onYuzTers: boolean; doluBolmeler: number[]; stokluGoz: number }
// doluBolmeler: bölme sırasına (0'dan) göre dolu kat sayısı (düzenleyicideki doluluk çubukları).
export const yerlesimRaflari = (db: Db, depoId: number): Promise<YerlesimRafHam[]> => db.sorgu(
  `SELECT r.id, r.surum, r.kod, r.tur, r.numaralama, r.ilk_bolme AS "ilkBolme", r.bolme_sayisi AS "bolmeSayisi", r.kat_sayisi AS "katSayisi",
     r.bolme_genislik_m AS "bolmeGenislikM", r.derinlik_m AS "derinlikM", r.kat_araligi_m AS "katAraligiM", r.x_m AS "xM", r.z_m AS "zM", r.aci, r.on_yuz_ters AS "onYuzTers",
     COALESCE((SELECT array_agg(d.n ORDER BY d.bolme_no) FROM (SELECT k.bolme_no, count(DISTINCT k.id) FILTER (WHERE EXISTS (SELECT 1 FROM stok_bakiye b WHERE b.konum_id = k.id))::int AS n
        FROM stok_konum k WHERE k.raf_id = r.id AND k.aktif GROUP BY k.bolme_no) d), '{}') AS "doluBolmeler",
     (SELECT count(DISTINCT b.konum_id)::int FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.raf_id = r.id) AS "stokluGoz"
   FROM stok_raf r WHERE r.aktif AND r.depo_id = $1 ORDER BY r.kod, r.id`, [depoId]);
// Numaralama değişince göz bölme sırasıyla yeni bölme no'ya geçer; iki adımda (geçici artı payla) tekillik bozulmadan.
export async function gozleriYenidenNumarala(db: Db, rafId: number, eski: number[], yeni: number[]): Promise<void> {
  const n = Math.min(eski.length, yeni.length), es: number[] = [], ye: number[] = [];
  for (let k = 0; k < n; k++) if (eski[k] !== yeni[k]) { es.push(eski[k]!); ye.push(yeni[k]!); }
  if (es.length === 0) return;
  await db.sorgu('UPDATE stok_konum k SET bolme_no = k.bolme_no + 100000 FROM unnest($2::int[]) AS e(b) WHERE k.raf_id = $1 AND k.bolme_no = e.b RETURNING k.id', [rafId, es]);
  await db.sorgu('UPDATE stok_konum k SET bolme_no = m.y, surum = k.surum + 1 FROM unnest($2::int[], $3::int[]) AS m(e, y) WHERE k.raf_id = $1 AND k.bolme_no = m.e + 100000 RETURNING k.id', [rafId, es, ye]);
}
export const kodDenetiminiErtele = (db: Db): Promise<unknown[]> => db.sorgu('SET CONSTRAINTS stok_konum_kod_tek DEFERRED');
export const kodDenetiminiAc = (db: Db): Promise<unknown[]> => db.sorgu('SET CONSTRAINTS stok_konum_kod_tek IMMEDIATE');

// ---- Arama ----------------------------------------------------------------------------------------------------------------
// $1 sade metin (tam eşleşme), $2 baştan, $3 içinde, $4 kaçırılmış sade metin ("-" ile biten kod sonu için).
const aramaDesenleri = (q: string): [string, string, string, string] => [aramaSade(q), basDeseni(q), icindeDeseni(q), icindeDeseni(q).slice(1, -1)];
export const konumAra = (db: Db, q: string, fasonsuz = false): Promise<{ konumId: number; kod: string; ad: string | null; satirSayisi: number }[]> => db.sorgu(
  `SELECT k.id AS "konumId", k.kod, k.ad, (SELECT count(*)::int FROM stok_bakiye b WHERE b.konum_id = k.id) AS "satirSayisi"
   FROM stok_konum k WHERE k.aktif ${fasonsuz ? "AND k.tur <> 'fason' " : ''}AND (${S('k.kod')} LIKE $2 OR ${S('k.kod')} LIKE '%-' || $4 OR ${S('k.ad')} LIKE $3)
   ORDER BY (${S('k.kod')} = $1) DESC, k.kod LIMIT 6`, aramaDesenleri(q));
export const rafAra = (db: Db, q: string): Promise<{ rafId: number; kod: string; rafTuru: 'palet' | 'celik' | 'konsol' | 'zemin' }[]> =>
  db.sorgu(`SELECT id AS "rafId", kod, tur AS "rafTuru" FROM stok_raf WHERE aktif AND (${S('kod')} = $1 OR ${S("'RAF ' || kod")} = $1) ORDER BY id LIMIT 3`, [aramaSade(q)]);
export const partiAra = (db: Db, q: string): Promise<{ partiId: number; lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null; uretimEmriId: number | null; malzemeId: number }[]> => db.sorgu(
  `SELECT id AS "partiId", lot_no AS "lotNo", tedarikci_parti_no AS "tedarikciPartiNo", dokum_no AS "dokumNo", uretim_emri_id AS "uretimEmriId", malzeme_id AS "malzemeId"
   FROM stok_parti WHERE ${S('lot_no')} LIKE $1 OR ${S('tedarikci_parti_no')} LIKE $1 OR ${S('dokum_no')} LIKE $1 ORDER BY kayit_zamani DESC LIMIT 4`, [icindeDeseni(q)]);

// Genel arama (Ctrl K, kart 1234): sütun ve sorgu public.arama_sade ile sadeleşir (Türkçe harf dil ayarına bırakılmaz); desenler
// çekirdekten sadeleşmiş ve kaçırılmış gelir. İfade trigram dizinini kullanır (göç 126000). Sıra: tam kod, koddan başlayan, yeniden eskiye.
interface AramaDesenleri { sade: string; icindeDeseni: string; basDeseni: string; sinir: number }
export interface PartiKaydi { partiId: number; lotNo: string; tedarikciPartiNo: string | null; dokumNo: string | null; uretimEmriId: number | null; malzemeId: number }
export const partiKayitAra = (db: Db, d: AramaDesenleri): Promise<PartiKaydi[]> => db.sorgu(
  `SELECT id::int AS "partiId", lot_no AS "lotNo", tedarikci_parti_no AS "tedarikciPartiNo", dokum_no AS "dokumNo", uretim_emri_id AS "uretimEmriId", malzeme_id AS "malzemeId"
   FROM stok_parti WHERE public.arama_sade(lot_no) LIKE $2 OR public.arama_sade(tedarikci_parti_no) LIKE $2 OR public.arama_sade(dokum_no) LIKE $2
   ORDER BY (public.arama_sade(lot_no) = $1) DESC, (public.arama_sade(lot_no) LIKE $3) DESC, kayit_zamani DESC, id DESC LIMIT $4`, [d.sade, d.icindeDeseni, d.basDeseni, d.sinir]);
// Konum ve raf tek listede: raf satırında rafTuru doludur, konum satırında ad ve satır sayısı. Raf tablosu küçüktür, dizin istemez.
export interface KonumKaydi { id: number; kod: string; ad: string | null; satirSayisi: number; rafTuru: 'palet' | 'celik' | 'konsol' | 'zemin' | null }
export const konumKayitAra = (db: Db, d: AramaDesenleri): Promise<KonumKaydi[]> => db.sorgu(
  `(SELECT k.id, k.kod, k.ad, (SELECT count(*)::int FROM stok_bakiye b WHERE b.konum_id = k.id) AS "satirSayisi", NULL::text AS "rafTuru"
    FROM stok_konum k WHERE k.aktif AND (public.arama_sade(k.kod) LIKE $2 OR public.arama_sade(k.ad) LIKE $2)
    ORDER BY (public.arama_sade(k.kod) = $1) DESC, (public.arama_sade(k.kod) LIKE $3) DESC, k.kod LIMIT $4)
   UNION ALL
   (SELECT r.id, r.kod, NULL, 0, r.tur FROM stok_raf r WHERE r.aktif AND (public.arama_sade(r.kod) LIKE $2 OR public.arama_sade('RAF ' || r.kod) LIKE $2)
    ORDER BY (public.arama_sade(r.kod) = $1) DESC, (public.arama_sade(r.kod) LIKE $3) DESC, r.kod LIMIT $4)`, [d.sade, d.icindeDeseni, d.basDeseni, d.sinir]);

// Sayım bekleyen dolu konum: hiç sayılmamış ya da son sayımı süreden eski (DEP-15, STK-9 a).
// enYeni verilirse o kadar göz, süresi en son dolandan başlar (Depo işleri); hiç sayılmamış göz sonda kalır.
export const sayimBekleyenGozler = (db: Db, gun: number, enYeni?: number): Promise<{ konumId: number; kod: string; sonSayim: string | null }[]> => db.sorgu(
  `SELECT k.id AS "konumId", k.kod, ${zamanMetni('k.son_sayim')} AS "sonSayim" FROM stok_konum k
   WHERE k.tur <> ALL($2::text[]) AND k.aktif AND EXISTS (SELECT 1 FROM stok_bakiye b WHERE b.konum_id = k.id)
     AND (k.son_sayim IS NULL OR k.son_sayim < now() - make_interval(days => $1::int))
   ORDER BY k.son_sayim ${enYeni === undefined ? 'NULLS FIRST' : 'DESC NULLS LAST'}, k.kod LIMIT $3`, [gun, SAYIM_DISI_KONUMLAR, enYeni ?? 200]);

// Kart #1124: sipariş satırlarına bağlı mal kabul belgeleri; düzeltilmiş (yerine yenisi gelmiş) belge listede yoktur.
export const siparisIrsaliyeleri = (db: Db, siparisSatirIdler: readonly number[]): Promise<{ siparisSatirId: number; malKabulId: number; malKabulNo: string; irsaliyeNo: string | null; zaman: string }[]> => db.sorgu(
  `SELECT DISTINCT s.siparis_satir_id AS "siparisSatirId", m.id AS "malKabulId", m.no AS "malKabulNo", m.irsaliye_no AS "irsaliyeNo", ${zamanMetni('m.zaman')} AS zaman
     FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id
    WHERE s.siparis_satir_id = ANY($1::int[]) AND NOT EXISTS (SELECT 1 FROM stok_mal_kabul d WHERE d.duzeltilen_id = m.id)
    ORDER BY zaman, "malKabulId"`, [siparisSatirIdler]);
// 4564: emrin bu konumdan teslim edilen miktarı malzeme başına (yoldaki gönderilen, alınan alınan kadar; red ve iptal sayılmaz).
// Bağ teslimin emridir: emirsiz partiden rezervle giden parça da sayılır (4481 D2).
export const konumdanEmirTeslimleri = (db: Db, konumId: number, uretimEmriId: number): Promise<{ malzemeId: number; statuId: number | null; miktar: string }[]> =>
  db.sorgu(
    `SELECT t.malzeme_id AS "malzemeId", t.statu_id AS "statuId", sum(CASE WHEN t.durum = 'teslim' THEN t.alinan ELSE t.miktar END)::text AS miktar
       FROM stok_teslim t
      WHERE t.kaynak_konum_id = $1 AND t.uretim_emri_id = $2 AND t.durum IN ('yolda', 'teslim') AND ${HATALI_TESLIMI_DEGIL_SQL('t')}
      GROUP BY t.malzeme_id, t.statu_id ORDER BY t.malzeme_id, t.statu_id NULLS FIRST`, [konumId, uretimEmriId]);
// 4705: operatörün iş panosu; istasyonlara yoldaki teslimler ve emirlerin istasyonlardan çıkan teslimleri, tek sorguda ve toplanmış.
export interface IstasyonEmirTeslimi { istasyonId: number; uretimEmriId: number; malzemeId: number; miktar: string; sayi: number }
export const istasyonlaraYoldaki = (db: Db, istasyonIdleri: readonly number[]): Promise<IstasyonEmirTeslimi[]> =>
  db.sorgu(
    `SELECT h.istasyon_id AS "istasyonId", t.uretim_emri_id AS "uretimEmriId", t.malzeme_id AS "malzemeId", sum(t.miktar)::text AS miktar, count(*)::int AS sayi
       FROM stok_teslim t JOIN stok_konum h ON h.id = t.hedef_konum_id
      WHERE t.durum = 'yolda' AND t.uretim_emri_id IS NOT NULL AND h.istasyon_id = ANY($1::int[]) AND ${HATALI_TESLIMI_DEGIL_SQL('t')}
      GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, [[...istasyonIdleri]]);
// Adım girdisine yolda gelen (4868): iste ucu düşer. Statü ayrı satırdır, ham girdi ile önceki adımın parçası karışmaz.
// İstasyondaki sayı gibi yalnız serbest olan sayılır: karar bekleyen ya da red malzeme eksiği kapatmaz. Sepetten emir yazmadan
// gönderilen parçanın emri, istasyondaki gibi partisinden bilinir.
export interface YoldakiGirdi { istasyonId: number; uretimEmriId: number; malzemeId: number; statuId: number | null; miktar: string }
export const yoldakiGirdiler = (db: Db, istasyonIdleri: readonly number[]): Promise<YoldakiGirdi[]> =>
  db.sorgu(
    `SELECT h.istasyon_id AS "istasyonId", COALESCE(t.uretim_emri_id, p.uretim_emri_id) AS "uretimEmriId", t.malzeme_id AS "malzemeId", t.statu_id AS "statuId", sum(t.miktar)::text AS miktar
       FROM stok_teslim t JOIN stok_konum h ON h.id = t.hedef_konum_id LEFT JOIN stok_parti p ON p.id = t.parti_id
      WHERE t.durum = 'yolda' AND t.kalite_durumu = 'serbest' AND COALESCE(t.uretim_emri_id, p.uretim_emri_id) IS NOT NULL AND h.istasyon_id = ANY($1::int[])
      GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`, [[...istasyonIdleri]]);
// statuId: parça rota statüsüyle çıkmış (işlenmiş); statüsüz (null) satır istasyona verilip işlenmeden dönen girdi de olabilir.
export type IstasyondanCikanTeslim = IstasyonEmirTeslimi & { statuId: number | null };
export const istasyonlardanEmirTeslimleri = (db: Db, emirIdleri: readonly number[]): Promise<IstasyondanCikanTeslim[]> =>
  db.sorgu(
    `SELECT k.istasyon_id AS "istasyonId", t.uretim_emri_id AS "uretimEmriId", t.malzeme_id AS "malzemeId", t.statu_id AS "statuId",
            sum(CASE WHEN t.durum = 'teslim' THEN t.alinan ELSE t.miktar END)::text AS miktar, count(*)::int AS sayi
       FROM stok_teslim t JOIN stok_konum k ON k.id = t.kaynak_konum_id
      WHERE t.durum IN ('yolda', 'teslim') AND t.uretim_emri_id = ANY($1::int[]) AND k.istasyon_id IS NOT NULL AND ${HATALI_TESLIMI_DEGIL_SQL('t')}
      GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`, [[...emirIdleri]]);
// 4569: emrin bu konumdan yoldaki ve alınan teslimleri (teslim etiketleri), yeni önce, en çok `sinir`.
export const konumdanEmirTeslimListesi = (db: Db, konumId: number, uretimEmriId: number, sinir: number): Promise<TeslimHam[]> =>
  db.sorgu(`${TESLIM_SECIMI} WHERE t.kaynak_konum_id = $1 AND t.uretim_emri_id = $2 AND t.durum IN ('yolda', 'teslim') AND ${HATALI_TESLIMI_DEGIL_SQL('t')} ORDER BY t.id DESC LIMIT $3`, [konumId, uretimEmriId, sinir]);
// 4404: malzeme etiketi bekleyen teslimler: istasyona ya da depoya giden, yoldaki ve aralık içinde gönderilen (alınan teslimin etiketi
// beklemez). 4871: depoya giden de bekler; yazıcı basmadıysa parça rafa etiketsiz girerdi. Sevk ve fason ucu beklemez.
// 4570: tamamı teslimsiz üretim etiketiyle etiketli teslim beklemez (etiketi zaten basılı). 4706: lotun kartıyla giden teslim de,
// kaliteye giden hatalı parça da (kendi hatalı etiketiyle gider) beklemez. 5415: fason için sevkiyat alanına alınan parça aynı anda alınmış
// yazılır; etiketi yine basılacaktır.
export interface EtiketTeslimiHam { id: number; no: string; malzemeId: number; miktar: string; uretimEmriId: number | null; gonderim: string }
export const etiketTeslimleri = (db: Db, baslangic: string, fasonNotu: string): Promise<EtiketTeslimiHam[]> =>
  db.sorgu(
    `SELECT t.id, t.no, t.malzeme_id AS "malzemeId", t.miktar::text AS miktar, t.uretim_emri_id AS "uretimEmriId", ${zamanMetni('t.gonderim')} AS gonderim
       FROM stok_teslim t JOIN stok_konum h ON h.id = t.hedef_konum_id
      WHERE ((t.durum = 'yolda' AND h.tur IN ('istasyon', 'raf_gozu', 'kabul', 'depo_zemini')) OR (t.durum = 'teslim' AND h.tur = 'sevkiyat' AND strpos(COALESCE(t.aciklama, ''), $2) > 0)) AND t.gonderim >= $1::timestamptz AND NOT ${KARTLA_GIDER} AND ${HATALI_TESLIMI_DEGIL_SQL('t')}
        AND t.miktar > COALESCE((SELECT sum(b.miktar) FROM stok_uretim_etiketi_teslim b WHERE b.teslim_id = t.id), 0)
      ORDER BY t.gonderim, t.id`, [baslangic, fasonNotu]);
// Kalite kararını yolda bekleyen teslimler; karar yazarken, kapanışla çakışmasın diye kilitli. Sahibi: teslimin işi; yazılmamışsa lotu üreten iş.
export const kararBekleyenTeslimler = (
  db: Db, malzemeId: number, statuId: number | null, { kilitle } = { kilitle: true },
): Promise<{ id: number; konumId: number; partiId: number | null; miktar: string; sahibi: number | null }[]> =>
  db.sorgu(
    `SELECT t.id, t.kaynak_konum_id AS "konumId", t.parti_id AS "partiId", t.miktar::text AS miktar,
            COALESCE(t.uretim_emri_id, (SELECT p.uretim_emri_id FROM stok_parti p WHERE p.id = t.parti_id)) AS sahibi
       FROM stok_teslim t
      WHERE t.durum = 'yolda' AND t.malzeme_id = $1 AND t.statu_id IS NOT DISTINCT FROM $2 AND t.kalite_durumu = 'karar_bekliyor'
      ORDER BY t.id${kilitle ? ' FOR UPDATE' : ''}`, [malzemeId, statuId]);
// Parçanın serbestken yola çıkmış bölümü (kararı sonradan verilen parça durdurulsun diye numarasıyla). Sahibi yukarıdaki gibi.
export const serbestYoldaki = (db: Db, malzemeId: number, statuId: number | null, emirler: readonly number[]): Promise<{ no: string; miktar: string }[]> =>
  db.sorgu(
    `SELECT t.no, t.miktar::text AS miktar FROM stok_teslim t
      WHERE t.durum = 'yolda' AND t.malzeme_id = $1 AND t.statu_id IS NOT DISTINCT FROM $2 AND t.kalite_durumu IN ('serbest', 'sartli')
        AND COALESCE(t.uretim_emri_id, (SELECT p.uretim_emri_id FROM stok_parti p WHERE p.id = t.parti_id)) = ANY($3::int[])
      ORDER BY t.id`, [malzemeId, statuId, [...emirler]]);
// Sürüm artar: teslimi eski kalitesiyle gören alıcı yenilemeden kapatamaz.
export const teslimKalitesiYaz = (db: Db, id: number, kalite: KaliteDurumu): Promise<unknown> =>
  db.sorgu("UPDATE stok_teslim SET kalite_durumu = $2, surum = surum + 1 WHERE id = $1 AND durum = 'yolda'", [id, kalite]);
