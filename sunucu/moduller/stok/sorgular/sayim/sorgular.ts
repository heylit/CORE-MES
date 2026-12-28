import type { Db } from '#cekirdek/db.ts';
import { islemKilidiDene } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KaliteDurumu, SifirlamaNedeni } from '#paylasilan/sozlesme/stok.ts';
import { AYRILMIS_SQL, DEFTER_FARKI_SECIMI, HATALI_TESLIMI_DEGIL_SQL, KULLANILABILIR_SQL } from '../ortak/sorgular.ts';
import { EMIRLI_AKIS_SQL } from '../uretim/sorgular.ts';

// ---- Kör sayım ve sayım farkı onayı (1279 a, 1691 teyit) ------------------------------------------------------------------
export const konumunSayimEsigi = async (db: Db, konumId: number): Promise<string> => (await db.tek<{ esik: string }>(
  'SELECT d.sayim_esik_yuzde::text AS esik FROM stok_konum k JOIN stok_depo d ON d.id = k.depo_id WHERE k.id = $1', [konumId]))?.esik ?? '0';
export interface SayimFarkiYeni {
  konumId: number; malzemeId: number; partiId: number | null; sistemMiktar: string; sayilanMiktar: string; sayanKisiId: number;
  // 4997: serbest dışındaki satır, sayım anındaki son hareket ve yalnız reddedilebilen fark; sıfırlamada verilmez.
  statuId?: number | null; kaliteDurumu?: KaliteDurumu; sonHareketId?: number | null; yalnizRet?: boolean;
  // 3417 a: kartı sıfırlamada kaynak, neden ve açıklama; verilmezse göz sayımı.
  sifirlama?: { neden: SifirlamaNedeni; aciklama: string | null };
}
// Aynı gözde bekleyen fark varsa yazılmaz (null döner): ikinci sayım ilk farkın kararını bekler.
export const sayimFarkiEkle = async (db: Db, f: SayimFarkiYeni): Promise<number | null> => (await db.tek<{ id: number }>(
  `INSERT INTO stok_sayim_farki (konum_id, malzeme_id, parti_id, sistem_miktar, sayilan_miktar, sayan_kisi_id, kaynak, neden, aciklama, statu_id, kalite_durumu, son_hareket_id, yalniz_ret)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
   ON CONFLICT (konum_id, malzeme_id, (COALESCE(parti_id, 0)), (COALESCE(statu_id, 0)), kalite_durumu) WHERE durum = 'bekliyor' DO NOTHING RETURNING id`,
  [f.konumId, f.malzemeId, f.partiId, f.sistemMiktar, f.sayilanMiktar, f.sayanKisiId, f.sifirlama ? 'sifirlama' : 'sayim', f.sifirlama?.neden ?? null,
    f.sifirlama?.aciklama ?? null, f.statuId ?? null, f.kaliteDurumu ?? 'serbest', f.sonHareketId ?? null, f.yalnizRet ?? false]))?.id ?? null;
export interface SayimFarkiHam {
  id: number; konumId: number; konumKod: string; depoId: number; malzemeId: number; partiId: number | null; lotNo: string | null; tedarikciPartiNo: string | null;
  dokumNo: string | null; partiEmirId: number | null; sistemMiktar: string; sayilanMiktar: string; guncelMiktar: string; sayanKisiId: number; sayimZamani: string;
  durum: 'bekliyor' | 'onaylandi' | 'reddedildi'; kararKisiId: number | null; kararZamani: string | null; kararNotu: string | null; hareketId: number | null; surum: number;
  kaynak: 'sayim' | 'sifirlama'; neden: SifirlamaNedeni | null; aciklama: string | null;
  dortGozsuz: boolean; baskaDurumda: boolean; statuId: number | null; kaliteDurumu: KaliteDurumu; sonHareketId: number | null; yalnizRet: boolean;
}
// Güncel miktar farkın kendi satırındadır (statü ve kalite dahil); sayımda yola çıkan düşülür, sıfırlamada düşülmez.
// Yalnız 4997'den önce açılmış fark içindir (son hareketi yok): o sayım statüyü ve kaliteyi bilmiyordu. Malzeme aynı gözde başka durumda da
// duruyorsa sayılan fazla o parçanın kendisi olabilir. Lot biliniyorsa aynı lot ve lotsuz satır, bilinmiyorsa malzemenin bütün satırları
// bakılır; eksi satır parça değildir. Sayımdan sonra çıkan ya da durumu değişen parça da sayılır. On dakika: kişi parçayı saymış, kaydetmeden
// parça gözden çıkmış olabilir. Bir dakika: durumu gözde değiştiren işlem sayımdan önce başlayıp sonra yazmış olabilir.
const baskaDurumVar = (malzeme: string, konum: string, parti: string, zaman: string): string => `(EXISTS (SELECT 1 FROM stok_bakiye b
      WHERE b.malzeme_id = ${malzeme} AND b.konum_id = ${konum} AND b.miktar > 0 AND (b.statu_id IS NOT NULL OR b.kalite_durumu <> 'serbest')
        AND (${parti} IS NULL OR b.parti_id IS NULL OR b.parti_id = ${parti}))
    OR EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.malzeme_id = ${malzeme} AND h.kaynak_konum_id = ${konum}
        AND ((h.zaman >= ${zaman} - interval '10 minutes' AND h.hedef_konum_id IS DISTINCT FROM ${konum}) OR h.zaman >= ${zaman} - interval '1 minute')
        AND (h.kaynak_statu_id IS NOT NULL OR COALESCE(h.kaynak_kalite_durumu, 'serbest') <> 'serbest')
        AND (${parti} IS NULL OR h.parti_id IS NULL OR h.parti_id = ${parti})))`;
const SAYIM_FARKI_SECIMI = `SELECT f.id, f.konum_id AS "konumId", k.kod AS "konumKod", k.depo_id AS "depoId", f.malzeme_id AS "malzemeId", f.parti_id AS "partiId",
  p.lot_no AS "lotNo", p.tedarikci_parti_no AS "tedarikciPartiNo", p.dokum_no AS "dokumNo", p.uretim_emri_id AS "partiEmirId",
  f.sistem_miktar::text AS "sistemMiktar", f.sayilan_miktar::text AS "sayilanMiktar",
  (COALESCE((SELECT b.miktar FROM stok_bakiye b WHERE b.malzeme_id = f.malzeme_id AND b.konum_id = f.konum_id AND b.parti_id IS NOT DISTINCT FROM f.parti_id
    AND b.statu_id IS NOT DISTINCT FROM f.statu_id AND b.kalite_durumu = f.kalite_durumu), 0)
   - CASE WHEN f.kaynak = 'sayim' THEN COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = f.konum_id
       AND t.malzeme_id = f.malzeme_id AND t.parti_id IS NOT DISTINCT FROM f.parti_id AND t.statu_id IS NOT DISTINCT FROM f.statu_id
       AND t.kalite_durumu = f.kalite_durumu), 0) ELSE 0 END)::text AS "guncelMiktar",
  f.sayan_kisi_id AS "sayanKisiId", ${zamanMetni('f.sayim_zamani')} AS "sayimZamani", f.durum, f.karar_kisi_id AS "kararKisiId",
  ${zamanMetni('f.karar_zamani')} AS "kararZamani", f.karar_notu AS "kararNotu", f.hareket_id AS "hareketId", f.surum,
  f.kaynak, f.neden, f.aciklama, f.dort_gozsuz AS "dortGozsuz",
  f.statu_id AS "statuId", f.kalite_durumu AS "kaliteDurumu", f.son_hareket_id::int AS "sonHareketId", f.yalniz_ret AS "yalnizRet",
  (f.durum = 'bekliyor' AND f.kaynak = 'sayim' AND f.son_hareket_id IS NULL AND NOT (f.sayilan_miktar = 0 AND f.sistem_miktar < 0)
    AND ${baskaDurumVar('f.malzeme_id', 'f.konum_id', 'f.parti_id', 'f.sayim_zamani')}) AS "baskaDurumda"
  FROM stok_sayim_farki f JOIN stok_konum k ON k.id = f.konum_id LEFT JOIN stok_parti p ON p.id = f.parti_id`;
export const gozdeBaskaDurumVar = async (db: Db, g: { malzemeId: number; konumId: number; partiId: number | null; sayimZamani: string }): Promise<boolean> =>
  (await db.tek<{ v: boolean }>(`SELECT ${baskaDurumVar('$1', '$2', '$3::bigint', '$4::timestamptz')} AS v`, [g.malzemeId, g.konumId, g.partiId, g.sayimZamani]))!.v;
// Kişi sayarken lotun işlem görmüş ya da serbest olmayan parçası gözde hareket görmüş mü: girmiş, çıkmış ya da durumu değişmiş. Ekran okuduğu
// son hareketi göndermezse son on dakikada gözden çıkan parçaya bakılır.
export const sayarkenDegistiMi = async (db: Db, g: { malzemeId: number; konumId: number; partiId: number | null; okunanHareketId: number | null }): Promise<boolean> =>
  (await db.tek<{ v: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.malzeme_id = $1
        AND ($3::bigint IS NULL OR h.parti_id IS NULL OR h.parti_id = $3::bigint OR h.hedef_parti_id = $3::bigint)
        AND ((h.kaynak_konum_id = $2 AND (h.kaynak_statu_id IS NOT NULL OR COALESCE(h.kaynak_kalite_durumu, 'serbest') <> 'serbest')
              AND (h.id > $4::bigint OR ($4::bigint IS NULL AND h.hedef_konum_id IS DISTINCT FROM $2 AND h.zaman >= now() - interval '10 minutes')))
          OR (h.hedef_konum_id = $2 AND h.id > $4::bigint AND (h.hedef_statu_id IS NOT NULL OR COALESCE(h.hedef_kalite_durumu, 'serbest') <> 'serbest')))) AS v`,
    [g.malzemeId, g.konumId, g.partiId, g.okunanHareketId]))!.v;
// Gözde sayılan malzemelerin bütün satırları kimlik sırasıyla kilitlenir: kalite kararı ve teslim aynı satırları bekler.
export const gozunSatirlariniKilitle = (db: Db, konumId: number, malzemeIdler: readonly number[]): Promise<unknown[]> =>
  db.sorgu('SELECT id FROM stok_bakiye WHERE konum_id = $1 AND malzeme_id = ANY($2::int[]) ORDER BY id FOR UPDATE', [konumId, [...malzemeIdler]]);
export const sonHareketKimligi = async (db: Db): Promise<number> => (await db.tek<{ id: number }>('SELECT COALESCE(max(id), 0)::int AS id FROM stok_hareketi'))!.id;
// Sayımdan sonra satırın kendisine ya da satırdan kalite kararı: kaynağı ile hedefinin kalitesi farklı her hareket (karantinadan çıkış ve
// bunların geri alınması dahil).
export const sonrakiKaliteKarariVarMi = async (db: Db, f: { konumId: number; malzemeId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; sonHareketId: number }): Promise<boolean> =>
  (await db.tek<{ v: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.id > $1 AND h.malzeme_id = $2 AND h.kaynak_konum_id IS NOT NULL AND h.hedef_konum_id IS NOT NULL
        AND COALESCE(h.kaynak_kalite_durumu, 'serbest') <> COALESCE(h.hedef_kalite_durumu, 'serbest')
        AND ((h.kaynak_konum_id = $3 AND h.parti_id IS NOT DISTINCT FROM $4 AND h.kaynak_statu_id IS NOT DISTINCT FROM $5 AND COALESCE(h.kaynak_kalite_durumu, 'serbest') = $6)
          OR (h.hedef_konum_id = $3 AND COALESCE(h.hedef_parti_id, h.parti_id) IS NOT DISTINCT FROM $4 AND h.hedef_statu_id IS NOT DISTINCT FROM $5 AND COALESCE(h.hedef_kalite_durumu, 'serbest') = $6))) AS v`,
    [f.sonHareketId, f.malzemeId, f.konumId, f.partiId, f.statuId, f.kaliteDurumu]))!.v;
// Onaylayana: lotların son 90 gündeki, geri alınmamış sayım hareketleri ve red ya da kararı bekleyen bakiyeleri.
export interface LotSayimHareketi { malzemeId: number; partiId: number; konumId: number; konumKod: string; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; fazla: boolean; tarih: string }
export const lotlarinSayimHareketleri = (db: Db, partiIdler: readonly number[]): Promise<LotSayimHareketi[]> => partiIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT h.malzeme_id AS "malzemeId", h.parti_id AS "partiId", k.id AS "konumId", k.kod AS "konumKod", COALESCE(h.hedef_statu_id, h.kaynak_statu_id) AS "statuId",
     COALESCE(h.hedef_kalite_durumu, h.kaynak_kalite_durumu, 'serbest') AS "kaliteDurumu", h.miktar::text AS miktar, h.tur = 'sayim_fazla' AS fazla,
     to_char(h.zaman AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY') AS tarih
     FROM stok_hareketi h JOIN stok_konum k ON k.id = COALESCE(h.hedef_konum_id, h.kaynak_konum_id)
    WHERE h.parti_id = ANY($1::bigint[]) AND h.tur IN ('sayim_fazla', 'sayim_eksik') AND h.zaman >= now() - interval '90 days'
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
    ORDER BY h.id DESC LIMIT 200`, [[...partiIdler]]);
export interface LotKararliBakiyesi { malzemeId: number; partiId: number; konumKod: string; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }
export const lotlarinKararliBakiyeleri = (db: Db, partiIdler: readonly number[]): Promise<LotKararliBakiyesi[]> => partiIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT b.malzeme_id AS "malzemeId", b.parti_id AS "partiId", k.kod AS "konumKod", b.statu_id AS "statuId", b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar
     FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.parti_id = ANY($1::bigint[]) AND b.kalite_durumu IN ('red', 'karar_bekliyor') AND b.miktar > 0 ORDER BY k.kod, b.id`, [[...partiIdler]]);
// Bekleyen farkların gözünde aynı parçadan (lot, statü ve kalite) yola çıkan miktar.
export const farklarinYoldakisi = (db: Db, farkIdler: readonly number[]): Promise<{ id: number; miktar: string }[]> => farkIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT f.id, sum(t.miktar)::text AS miktar FROM stok_sayim_farki f JOIN stok_teslim t ON t.durum = 'yolda' AND t.kaynak_konum_id = f.konum_id AND t.malzeme_id = f.malzeme_id
      AND (f.parti_id IS NULL OR t.parti_id IS NULL OR t.parti_id = f.parti_id)
    WHERE f.id = ANY($1::bigint[]) GROUP BY f.id`, [[...farkIdler]]);
// Bekleyenlerin hepsi ve karara bağlanan son 50 fark.
export const sayimFarklari = (db: Db): Promise<SayimFarkiHam[]> => db.sorgu(
  `(${SAYIM_FARKI_SECIMI} WHERE f.durum = 'bekliyor' ORDER BY f.id)
   UNION ALL (${SAYIM_FARKI_SECIMI} WHERE f.durum <> 'bekliyor' ORDER BY f.karar_zamani DESC, f.id DESC LIMIT 50)`);
export const sayimFarkiBul = (db: Db, id: number, kilit = false): Promise<SayimFarkiHam | null> =>
  db.tek(`${SAYIM_FARKI_SECIMI} WHERE f.id = $1${kilit ? ' FOR UPDATE OF f' : ''}`, [id]);
export const sayimFarkiVarMi = async (db: Db, id: number): Promise<boolean> => (await db.tek('SELECT 1 FROM stok_sayim_farki WHERE id = $1', [id])) !== null;
export const bekleyenSayimFarkiSayisi = async (db: Db): Promise<number> =>
  Number((await db.tek<{ n: string }>("SELECT count(*)::text AS n FROM stok_sayim_farki WHERE durum = 'bekliyor'"))?.n ?? 0);
// 4445: sayanın onay bekleyen farkı; bildirim görevi sayan başına tektir, sıfıra inince kapanır.
export const kisininBekleyenSayimFarkiSayisi = async (db: Db, sayanKisiId: number): Promise<number> =>
  Number((await db.tek<{ n: string }>("SELECT count(*)::text AS n FROM stok_sayim_farki WHERE durum = 'bekliyor' AND sayan_kisi_id = $1", [sayanKisiId]))?.n ?? 0);
// Kararı sayan verdiyse satır dört gözsüz işaretlenir (4745); iznin denetimi servistedir, tutarlılığı kısıttadır.
export const sayimFarkiKarar = (db: Db, id: number, surum: number, k: { durum: 'onaylandi' | 'reddedildi'; kisiId: number; not: string | null; hareketId: number | null }): Promise<{ id: number } | null> =>
  db.tek(`UPDATE stok_sayim_farki SET durum = $3, karar_kisi_id = $4, karar_zamani = now(), karar_notu = $5, hareket_id = $6, dort_gozsuz = (sayan_kisi_id = $4),
            surum = surum + 1
          WHERE id = $1 AND surum = $2 AND durum = 'bekliyor' RETURNING id`, [id, surum, k.durum, k.kisiId, k.not, k.hareketId]);
export const sayimEsikleri = (db: Db): Promise<{ depoId: number; depoKod: string; depoAd: string; esikYuzde: string; surum: number }[]> =>
  db.sorgu('SELECT id AS "depoId", kod AS "depoKod", ad AS "depoAd", sayim_esik_yuzde::text AS "esikYuzde", surum FROM stok_depo WHERE aktif ORDER BY kod, id');
export const sayimEsigiYaz = (db: Db, depoId: number, surum: number, esikYuzde: string): Promise<{ id: number } | null> =>
  db.tek('UPDATE stok_depo SET sayim_esik_yuzde = $3, surum = surum + 1 WHERE id = $1 AND surum = $2 AND aktif RETURNING id', [depoId, surum, esikYuzde]);

// Değişiklik etkisi (1647): malzemenin pozitif bakiyesi parti başına (partisiz bakiye parti kimliği boş tek satır), partinin revizyonuyla.
export interface PartiBakiyesi { malzemeId: number; partiId: number | null; lotNo: string | null; parcaRevizyonu: string | null; miktar: string }
export const malzemePartiBakiyeleri = (db: Db, malzemeIdler: readonly number[]): Promise<PartiBakiyesi[]> => db.sorgu(
  `SELECT b.malzeme_id AS "malzemeId", b.parti_id AS "partiId", p.lot_no AS "lotNo", p.parca_revizyonu AS "parcaRevizyonu", sum(b.miktar)::text AS miktar
     FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id
    WHERE b.malzeme_id = ANY($1::int[])
    GROUP BY b.malzeme_id, b.parti_id, p.lot_no, p.parca_revizyonu
   HAVING sum(b.miktar) > 0
    ORDER BY b.malzeme_id, b.parti_id NULLS FIRST`, [[...malzemeIdler]]);

// ---- Gece defter karşılaştırması (1692 a) ----------------------------------------------------------------------------------
// Son karşılaştırmanın zamanı; hiç yapılmadıysa null.
export const sonDefterKarsilastirmasi = (db: Db): Promise<{ id: number; zaman: string; farkSayisi: number } | null> =>
  db.tek(`SELECT id, ${zamanMetni('zaman')} AS zaman, fark_sayisi AS "farkSayisi" FROM stok_defter_karsilastirma ORDER BY zaman DESC, id DESC LIMIT 1`);
// Bugün (İstanbul günü) karşılaştırma yapıldı mı ve yerel saat eşiği geçti mi: iş saatte bir koşar, gece bir kez karşılaştırır.
export const defterKarsilastirmaZamaniMi = async (db: Db, saat: number): Promise<boolean> => (await db.tek<{ zamani: boolean }>(
  `SELECT extract(hour FROM now() AT TIME ZONE 'Europe/Istanbul') >= $1
      AND NOT EXISTS (SELECT 1 FROM stok_defter_karsilastirma WHERE (zaman AT TIME ZONE 'Europe/Istanbul')::date = (now() AT TIME ZONE 'Europe/Istanbul')::date) AS zamani`,
  [saat]))?.zamani ?? false;
// Elle istenen tur en çok bu kadar yeni bir sonucu yinelemez.
export const defterKarsilastirmaTazeMi = async (db: Db, dakika: number): Promise<boolean> => (await db.tek<{ taze: boolean }>(
  'SELECT EXISTS (SELECT 1 FROM stok_defter_karsilastirma WHERE zaman > now() - make_interval(mins => $1)) AS taze', [dakika]))?.taze ?? false;
export const defterKarsilastirmaKilidi = (db: Db): Promise<boolean> => islemKilidiDene(db, 'stok-defter-karsilastirma');
export const stokSatiriSay = async (db: Db): Promise<number> => (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye'))?.n ?? 0;
// Karşılaştırmayı tek ifadede yazar: tur satırı ve farkları aynı anlık görüntüden.
export const defterKarsilastir = async (db: Db): Promise<{ id: number; farkSayisi: number }> => (await db.tek<{ id: number; farkSayisi: number }>(
  `WITH f AS (${DEFTER_FARKI_SECIMI}),
        k AS (INSERT INTO stok_defter_karsilastirma (fark_sayisi) SELECT count(*) FROM f RETURNING id, fark_sayisi),
        y AS (INSERT INTO stok_defter_farki (karsilastirma_id, malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, bakiye, defter)
              SELECT k.id, f.malzeme_id, f.konum_id, f.parti_id, f.statu_id, f.kalite_durumu, f.bakiye, f.defter FROM f, k)
   SELECT id, fark_sayisi AS "farkSayisi" FROM k`))!;
export interface DefterFarkiHam {
  malzemeId: number; malzemeAd: string | null; konumId: number; konumKod: string | null; partiId: number | null; lotNo: string | null;
  statuId: number | null; kaliteDurumu: string; bakiye: string; defter: string;
}
export const defterFarklari = (db: Db, karsilastirmaId: number): Promise<DefterFarkiHam[]> => db.sorgu(
  `SELECT f.malzeme_id AS "malzemeId", m.kayit #>> '{com,ad}' AS "malzemeAd", f.konum_id AS "konumId", k.kod AS "konumKod", f.parti_id AS "partiId",
     p.lot_no AS "lotNo", f.statu_id AS "statuId", f.kalite_durumu AS "kaliteDurumu", f.bakiye::text AS bakiye, f.defter::text AS defter
   FROM stok_defter_farki f LEFT JOIN malzeme_katalog_karti m ON m.no = f.malzeme_id LEFT JOIN stok_konum k ON k.id = f.konum_id
     LEFT JOIN stok_parti p ON p.id = f.parti_id
   WHERE f.karsilastirma_id = $1 ORDER BY k.kod NULLS LAST, f.malzeme_id, f.parti_id NULLS FIRST`, [karsilastirmaId]);

// Geliştirme paketi (5110): büyük farktan başlayarak en çok `farkSiniri` satır ve her birinin son hareketleri. Hareket, karşılaştırmanın
// saydığı eksenlerle (yer, lot, statü, kalite) eşleşir; başka eksendeki hareket farkı açıklamaz. Kart, lot, raf ve kişi adı dönmez.
export interface FarkDokumuHam {
  kalem: number; lotlu: boolean; statulu: boolean; kaliteDurumu: string; bakiye: string; defter: string; hareketSayisi: number;
  hareketler: { tur: string; miktar: string; an: string }[];
}
export const defterFarkDokumu = (db: Db, karsilastirmaId: number, farkSiniri: number, hareketSiniri: number): Promise<FarkDokumuHam[]> => db.sorgu(
  `WITH s AS (SELECT f.*, abs(f.bakiye - f.defter) AS buyukluk FROM stok_defter_farki f WHERE f.karsilastirma_id = $1),
        k AS (SELECT malzeme_id, row_number() OVER (ORDER BY max(buyukluk) DESC, malzeme_id) AS kalem FROM s GROUP BY malzeme_id),
        b AS (SELECT s.*, k.kalem FROM s JOIN k USING (malzeme_id)
               ORDER BY s.buyukluk DESC, k.kalem, s.konum_id, s.parti_id NULLS FIRST, s.statu_id NULLS FIRST, s.kalite_durumu LIMIT $2)
   SELECT s.kalem::int AS kalem, s.parti_id IS NOT NULL AS lotlu, s.statu_id IS NOT NULL AS statulu, s.kalite_durumu AS "kaliteDurumu",
          s.bakiye::text AS bakiye, s.defter::text AS defter, COALESCE(x.sayi, 0)::int AS "hareketSayisi", COALESCE(x.hareketler, '[]'::json) AS hareketler
     FROM b AS s CROSS JOIN LATERAL (
       SELECT max(y.sayi) AS sayi, json_agg(json_build_object('tur', y.tur, 'miktar', y.etki::text, 'an', ${zamanMetni('y.zaman')}) ORDER BY y.zaman DESC, y.id DESC) AS hareketler
         FROM (SELECT h.id, h.tur, h.zaman, e.etki, count(*) OVER () AS sayi
                 FROM stok_hareketi h CROSS JOIN LATERAL (VALUES
                   (h.hedef_konum_id, COALESCE(h.hedef_parti_id, h.parti_id), h.hedef_statu_id, COALESCE(h.hedef_kalite_durumu, 'serbest'), h.miktar),
                   (h.kaynak_konum_id, h.parti_id, h.kaynak_statu_id, COALESCE(h.kaynak_kalite_durumu, 'serbest'), -h.miktar)) e (konum_id, parti_id, statu_id, kalite_durumu, etki)
                WHERE h.malzeme_id = s.malzeme_id AND e.konum_id = s.konum_id AND e.parti_id IS NOT DISTINCT FROM s.parti_id
                  AND e.statu_id IS NOT DISTINCT FROM s.statu_id AND e.kalite_durumu = s.kalite_durumu
                ORDER BY h.zaman DESC, h.id DESC LIMIT $3) y) x
    ORDER BY s.buyukluk DESC, s.kalem, s.konum_id, s.parti_id NULLS FIRST, s.statu_id NULLS FIRST, s.kalite_durumu`, [karsilastirmaId, farkSiniri, hareketSiniri]);

// ---- Sayım ve düzeltme (3417 a) ---------------------------------------------------------------------------------------------
export interface SifirlamaBakiyesiHam {
  konumId: number; konumKod: string; depoKod: string; partiId: number | null; lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null;
  partiEmirId: number | null; miktar: string; statuId: number | null; kaliteDurumu: KaliteDurumu;
}
// Kartın sıfırdan farklı bütün bakiye satırları (aktif konumlarda), depo ve göz koduna göre.
export const sifirlamaBakiyeleri = (db: Db, malzemeId: number): Promise<SifirlamaBakiyesiHam[]> => db.sorgu(
  `SELECT b.konum_id AS "konumId", k.kod AS "konumKod", d.kod AS "depoKod", b.parti_id AS "partiId", p.lot_no AS "lotNo", p.tedarikci_parti_no AS "tedarikciPartiNo",
     p.dokum_no AS "dokumNo", p.uretim_emri_id AS "partiEmirId", b.miktar::text AS miktar, b.statu_id AS "statuId", b.kalite_durumu AS "kaliteDurumu"
     FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_depo d ON d.id = k.depo_id LEFT JOIN stok_parti p ON p.id = b.parti_id
    WHERE b.malzeme_id = $1 AND b.miktar <> 0 AND k.aktif
    ORDER BY d.kod, k.kod, b.parti_id NULLS FIRST, b.statu_id NULLS FIRST, b.kalite_durumu`, [malzemeId]);
// Kartın serbest satırlarında onay bekleyen farklar: aynı satırda ikinci fark açılmaz; başka durumdaki parçanın farkı serbesti durdurmaz.
export const bekleyenFarkAnahtarlari = (db: Db, malzemeId: number): Promise<{ konumId: number; partiId: number | null }[]> => db.sorgu(
  `SELECT konum_id AS "konumId", parti_id AS "partiId" FROM stok_sayim_farki WHERE malzeme_id = $1 AND durum = 'bekliyor'
     AND statu_id IS NULL AND kalite_durumu = 'serbest'`, [malzemeId]);
export const bekleyenFarklar = (db: Db, malzemeIdler: readonly number[]): Promise<{ malzemeId: number; konumId: number; partiId: number | null }[]> => db.sorgu(
  `SELECT malzeme_id AS "malzemeId", konum_id AS "konumId", parti_id AS "partiId" FROM stok_sayim_farki WHERE malzeme_id = ANY($1::bigint[]) AND durum = 'bekliyor'
     AND statu_id IS NULL AND kalite_durumu = 'serbest'`, [malzemeIdler]);
// Açık "stoktan karşıla" istekleri (3398-2).
export const acikAyirmaIstekleri = (db: Db, malzemeId: number): Promise<{ id: number; talepNo: string; miktar: string }[]> => db.sorgu(
  `SELECT id, talep_no AS "talepNo", miktar::text AS miktar FROM stok_ayirma_istegi WHERE malzeme_id = $1 AND durum IN ('bekliyor', 'ayrildi') ORDER BY id`, [malzemeId]);
export interface SonDuzeltmeHam {
  hareketId: number; fisNo: string | null; zaman: string; tur: 'sayim_fazla' | 'sayim_eksik'; konumId: number; konumKod: string; malzemeId: number; partiId: number | null;
  lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null; partiEmirId: number | null; miktar: string; kaynak: 'sayim' | 'sifirlama';
  neden: SifirlamaNedeni | null; sayanKisiId: number; onaylayanKisiId: number | null; geriAlindi: boolean; dortGozsuz: boolean;
  statuId: number | null; kaliteDurumu: KaliteDurumu;
}
// Son günlerin sayım fazlası ve eksiği hareketleri. Fark kaydı olanın sayanı fark kaydından, onaylayanı hareketin kişisidir; eşik içinde
// onaysız yazılan sayımın sayanı hareketin kişisidir, onaylayanı yoktur. sinir + 1 satır okunur: fazlası "kesildi" demektir.
export const sonDuzeltmeler = (db: Db, gun: number, sinir: number, malzemeId: number | null = null): Promise<SonDuzeltmeHam[]> => db.sorgu(
  `SELECT h.id AS "hareketId", COALESCE((SELECT f.no FROM stok_fis_satiri fs JOIN stok_fis f ON f.id = fs.fis_id WHERE fs.hareket_id = h.id LIMIT 1),
       (SELECT f.no FROM stok_hareket_fisi_satiri hs JOIN stok_hareket_fisi f ON f.id = hs.fis_id WHERE hs.hareket_id = h.id LIMIT 1)) AS "fisNo",
     ${zamanMetni('h.zaman')} AS zaman, h.tur, COALESCE(h.hedef_konum_id, h.kaynak_konum_id) AS "konumId", k.kod AS "konumKod", h.malzeme_id AS "malzemeId",
     h.parti_id AS "partiId", p.lot_no AS "lotNo", p.tedarikci_parti_no AS "tedarikciPartiNo", p.dokum_no AS "dokumNo", p.uretim_emri_id AS "partiEmirId",
     h.miktar::text AS miktar, COALESCE(sf.kaynak, 'sayim') AS kaynak, sf.neden, COALESCE(sf.sayan_kisi_id, h.kisi_id) AS "sayanKisiId",
     CASE WHEN sf.id IS NULL THEN NULL ELSE h.kisi_id END AS "onaylayanKisiId",
     EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) AS "geriAlindi", COALESCE(sf.dort_gozsuz, false) AS "dortGozsuz",
     COALESCE(h.hedef_statu_id, h.kaynak_statu_id) AS "statuId", COALESCE(h.hedef_kalite_durumu, h.kaynak_kalite_durumu, 'serbest') AS "kaliteDurumu"
     FROM stok_hareketi h JOIN stok_konum k ON k.id = COALESCE(h.hedef_konum_id, h.kaynak_konum_id) LEFT JOIN stok_parti p ON p.id = h.parti_id
     LEFT JOIN stok_sayim_farki sf ON sf.hareket_id = h.id
    WHERE h.tur IN ('sayim_fazla', 'sayim_eksik') AND h.zaman >= now() - make_interval(days => $1) AND ($3::int IS NULL OR h.malzeme_id = $3)
    ORDER BY h.zaman DESC, h.id DESC LIMIT $2`, [gun, sinir + 1, malzemeId]);

// 4927: sayım listesinin bakiyeleri, tesiste duran her satır (karantina, red ve istasyon dahil). Teslime çıkmış miktar kaynak gözünde artık
// durmadığı için düşülür. ayrilabilir: satır emre ayırmaya girer (statuToplami ile aynı yerler, kullanılabilir kalite). Belge: lotun
// düzeltilmemiş son mal kabulü; başlangıç stoğu mal kabul sayılmaz.
export interface SayimListesiHam {
  malzemeId: number; konumKod: string; statuId: number | null; lotNo: string | null; miktar: string; malKabulNo: string | null; ayrilabilir: boolean;
}
export const sayimListesiBakiyeleri = (db: Db): Promise<SayimListesiHam[]> => db.sorgu(
  `SELECT x.malzeme_id AS "malzemeId", x.kod AS "konumKod", x.statu_id AS "statuId", p.lot_no AS "lotNo", x.miktar::text AS miktar, x.ayrilabilir,
          (SELECT m.no FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id
            WHERE s.parti_id = x.parti_id AND m.tur <> 'baslangic' AND NOT EXISTS (SELECT 1 FROM stok_mal_kabul d WHERE d.duzeltilen_id = m.id)
            ORDER BY s.id DESC LIMIT 1) AS "malKabulNo"
     FROM (SELECT b.malzeme_id, k.kod, b.statu_id, b.parti_id,
                  k.tur NOT IN (${AYRILMIS_SQL}) AND b.${KULLANILABILIR_SQL} AS ayrilabilir,
                  sum(b.miktar) - CASE WHEN b.${KULLANILABILIR_SQL} THEN COALESCE((SELECT sum(t.miktar) FROM stok_teslim t
                    WHERE t.durum = 'yolda' AND t.malzeme_id = b.malzeme_id AND t.kaynak_konum_id = k.id AND t.parti_id IS NOT DISTINCT FROM b.parti_id
                      AND t.statu_id IS NOT DISTINCT FROM b.statu_id), 0) ELSE 0 END AS miktar
             FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
            WHERE k.tur NOT IN ('fason', 'yolda')
            GROUP BY b.malzeme_id, k.id, k.kod, k.tur, b.statu_id, b.parti_id, b.${KULLANILABILIR_SQL}) x
     LEFT JOIN stok_parti p ON p.id = x.parti_id
    WHERE x.miktar > 0 ORDER BY x.kod, x.malzeme_id, p.lot_no, x.statu_id`);

// ---- Eksiye düşmüş işlem görmüş satırın sayımı (5013) ----------------------------------------------------------------------
export interface SatirAnahtari { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu }
// Satırdan bıraktığından çoğunu almış işler (yoldaki teslimi düşülmüş).
export const satirdaEksisiOlanlar = async (db: Db, a: SatirAnahtari): Promise<number[]> => (await db.sorgu<{ emir: number }>(
  `SELECT a.emir FROM (${EMIRLI_AKIS_SQL}) a
    WHERE a.konum = $2 AND a.parti IS NOT DISTINCT FROM $3 AND a.statu IS NOT DISTINCT FROM $4 AND a.kalite = $5
    GROUP BY a.emir HAVING sum(a.m) < 0 ORDER BY a.emir`, [[a.malzemeId], a.konumId, a.partiId, a.statuId, a.kaliteDurumu])).map((x) => x.emir);
// Aynı parçanın (kart, hâl, lot) alınmayı bekleyen teslimi: verilen işlerin, işi yazılmamış ya da bu yerden çıkmış. Lotsuz satırda parçanın lotu bilinmez, bütün
// lotlara bakılır. İş verilmezse her teslim.
export const parcaninBekleyenTeslimiVarMi = async (db: Db, a: SatirAnahtari & { emirler: readonly number[] }): Promise<boolean> => (await db.tek<{ v: boolean }>(
  `SELECT EXISTS (SELECT 1 FROM stok_teslim t WHERE t.durum = 'yolda' AND ${HATALI_TESLIMI_DEGIL_SQL('t')} AND t.malzeme_id = $1 AND t.statu_id IS NOT DISTINCT FROM $2::int
      AND ($3::bigint IS NULL OR t.parti_id IS NULL OR t.parti_id = $3::bigint)
      AND (cardinality($4::int[]) = 0 OR t.uretim_emri_id IS NULL OR t.uretim_emri_id = ANY($4::int[]) OR t.kaynak_konum_id = $5)) AS v`,
  [a.malzemeId, a.statuId, a.partiId, [...a.emirler], a.konumId]))!.v;
// İşlerin başka yerde duran aynı parçası (firmadaki, yoldaki ve reddedilen hariç): teslim alınınca eksiyi kapatır. Kararı bekleyen parça da serbest
// bırakılıp gelebilir.
export const parcaninBaskaYeri = (db: Db, a: SatirAnahtari & { emirler: readonly number[] }): Promise<{ uretimEmriId: number; konumKod: string }[]> => db.sorgu(
  `SELECT a.emir AS "uretimEmriId", k.kod AS "konumKod" FROM (${EMIRLI_AKIS_SQL}) a JOIN stok_konum k ON k.id = a.konum AND k.tur NOT IN ('fason', 'yolda')
     JOIN stok_bakiye b ON b.malzeme_id = a.malzeme AND b.konum_id = a.konum AND b.parti_id IS NOT DISTINCT FROM a.parti AND b.statu_id IS NOT DISTINCT FROM a.statu AND b.kalite_durumu = a.kalite AND b.miktar > 0
    WHERE a.konum <> $2 AND a.statu IS NOT DISTINCT FROM $3 AND a.kalite <> 'red' AND a.emir = ANY($4::int[]) AND ($5::bigint IS NULL OR a.parti = $5::bigint)
    GROUP BY a.emir, k.kod, a.parti HAVING sum(a.m) > 0 ORDER BY a.emir, k.kod LIMIT 1`, [[a.malzemeId], a.konumId, a.statuId, [...a.emirler], a.partiId]);
