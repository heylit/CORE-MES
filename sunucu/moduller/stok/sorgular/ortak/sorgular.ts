import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { icindeDeseni } from '#paylasilan/kayit-aramasi.ts';
import type { DevreyeFisiTuru } from '#paylasilan/sozlesme/stok.ts';
import { AYRILMIS_KONUM_TURLERI, KULLANILABILIR_KALITE, SERBEST_YERLER, TAKIM_YERI_TURLERI, hareketinFisBagi } from '../../kurallar.ts';
import type { HareketYeni } from '../bakiye/sorgular.ts';

// Sabit tür adları; kullanıcı girdisi değildir.
export const TAKIM_YERI_SQL = TAKIM_YERI_TURLERI.map((t) => `'${t}'`).join(', ');
export const AYRILMIS_SQL = AYRILMIS_KONUM_TURLERI.map((t) => `'${t}'`).join(', ');
export const KULLANILABILIR_SQL = `kalite_durumu IN (${KULLANILABILIR_KALITE.map((t) => `'${t}'`).join(', ')})`;
export const SERBEST_YER_SQL = Object.entries(SERBEST_YERLER).flatMap(([tur, sayilir]) => (sayilir ? [`'${tur}'`] : [])).join(', ');
// 5349: hatalı parçanın -H lotuna ayrılmış payı; kararını Kalite Merkezi verir. Kaliteye bakmadan okuyan ya da karar bekleyeni (ilk parça, fason
// dönüşü) arayan sorgu onu bununla dışarıda tutar. Serbest ve şartlı satırı okuyan zaten görmez.
export const HATALI_PAYI_SQL = (parti: string): string =>
  `EXISTS (SELECT 1 FROM stok_parti hp JOIN stok_refakat_partisi hr ON hr.id = hp.refakat_partisi_id WHERE hp.id = ${parti} AND hr.hatali_kaydi_id IS NOT NULL)`;
export const HATALI_PAYI_DEGIL_SQL = (b: string): string => `NOT (${b}.kalite_durumu IN ('red', 'karar_bekliyor') AND ${HATALI_PAYI_SQL(`${b}.parti_id`)})`;
// Hatalı parçanın kaliteye giden teslimi: emrin gelen, giden ya da beklenen malzemesi değildir (hataliTeslimKimligi).
export const HATALI_TESLIMI_DEGIL_SQL = (t: string): string => `${t}.kaynak_kimligi NOT LIKE 'hatali:%'`;
// Serbest stok (4889): statüsüz, kullanılabilir kalitede ve yeri sayılan (SERBEST_YERLER: depo ve istasyon) bakiye. Stok ekranı, kritik sayıları,
// MRP, reçete seçicisi ve 360 bu tek tanımı okur. Emre ayırmanın sınırı ayrıdır (statuToplami): fasondaki malzeme orada sayılır.
export const SERBEST_BAKIYE_SQL = (b: string, k: string): string => `(${b}.statu_id IS NULL AND ${b}.${KULLANILABILIR_SQL} AND ${k}.tur IN (${SERBEST_YER_SQL}))`;
export const SERBEST_MIKTAR_SQL = (b: string, k: string): string => `CASE WHEN ${SERBEST_BAKIYE_SQL(b, k)} THEN ${b}.miktar ELSE 0 END`;
// Kartın serbest stoğu; bakiyesi yoksa 0. malzeme: kartı veren SQL ifadesi.
export const SERBEST_TOPLAM_SQL = (malzeme: string): string =>
  `(SELECT COALESCE(sum(${SERBEST_MIKTAR_SQL('b', 'k')}), 0) FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = ${malzeme})`;
// Seviyesi olan kartlardan serbesti seviyede ya da altında olanlar; bakiyesi olmayan 0 sayılır. OFFSET 0 toplamın süzgeçte ikinci kez
// hesaplanmasını önler.
export const KRITIKLER_SQL = `(SELECT s.* FROM (SELECT a.malzeme_id, a.kritik_seviye, COALESCE(sum(${SERBEST_MIKTAR_SQL('b', 'k')}), 0) AS serbest
    FROM stok_malzeme_ayari a LEFT JOIN (stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id) ON b.malzeme_id = a.malzeme_id
    WHERE a.kritik_seviye IS NOT NULL GROUP BY a.malzeme_id, a.kritik_seviye OFFSET 0) s WHERE s.serbest <= s.kritik_seviye)`;
export const KRITIK_SAYISI_SQL = `(SELECT count(*)::int FROM ${KRITIKLER_SQL} x)`;
// Kartın bakiye toplamları tek okumada.
export const KART_TOPLAMI_SQL = (malzeme: string): string => `(SELECT COALESCE(sum(b.miktar), 0) AS toplam, COALESCE(sum(${SERBEST_MIKTAR_SQL('b', 'k')}), 0) AS serbest,
      COALESCE(sum(b.miktar) FILTER (WHERE b.statu_id IS NOT NULL), 0) AS statude, count(DISTINCT b.konum_id)::int AS konumlar, bool_or(b.miktar < 0) AS eksi,
      bool_or(k.tur = 'kabul') AS kabulde, bool_or(b.statu_id IS NOT NULL AND b.miktar <> 0) AS statulu
    FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = ${malzeme})`;

// Metin süzgeçleri Türkçe harfi dil ayarına bırakmaz (C.UTF-8'de 'IŞIK' ILIKE 'ışık' yanlıştır): sütun public.arama_sade'den geçer,
// desen paylasilan/kayit-aramasi.ts ile sadeleşir ve joker karakterleri kaçırılır. ILIKE yazılmaz.
export const S = (sutun: string): string => `public.arama_sade(${sutun})`;
export const icinde = (metin: string | undefined | null): string | null => (metin == null ? null : icindeDeseni(metin));
// 4600: Yapılanlar tablosunda satırın ne iş olduğu. İlk uyan kol kazanır: başlangıç stoğu da mal kabul girişidir, önce o sorulur;
// teslim fişi ve terminal, CNC, emir akışı istasyona giden malzemedir (malzeme akışı). Liste süzgeci de aynı ifadeyi kullanır.
const HAREKET_AKISI = '(SELECT f.akis FROM stok_hareket_fisi f WHERE f.id = hs.fis_id)';
export const YAPILAN_IS_SQL = `CASE
  WHEN h.tur = 'geri_alma' THEN 'geri_alma'
  WHEN EXISTS (SELECT 1 FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id WHERE m.tur = 'baslangic' AND s.hareket_id = h.id) THEN 'baslangic'
  WHEN h.tur IN ('sayim_fazla', 'sayim_eksik') THEN 'sayim'
  WHEN h.giris_kaynagi = 'mal_kabul' THEN 'mal_kabul'
  WHEN h.giris_kaynagi = 'uretim' THEN 'uretim'
  WHEN h.cikis_nedeni = 'sevk' OR ${HAREKET_AKISI} = 'sevk' THEN 'sevk'
  WHEN h.cikis_nedeni IN ('tedarikci_iade', 'musteriye_iade') THEN 'iade'
  WHEN h.cikis_nedeni = 'fire' THEN 'fire'
  WHEN h.cikis_nedeni = 'uretime_sarf' THEN 'sarf'
  WHEN ${HAREKET_AKISI} = 'fason' THEN 'fason'
  WHEN fs.fis_id IS NOT NULL OR ${HAREKET_AKISI} IN ('terminal', 'cnc', 'emir') THEN 'akis'
  WHEN h.tur = 'transfer' THEN 'transfer'
  WHEN h.tur = 'giris' THEN 'giris'
  ELSE 'cikis' END`;
export const HAREKET_SECIMI = `SELECT h.id, ${zamanMetni('h.zaman')} AS zaman, h.tur, h.malzeme_id AS "malzemeId", h.parti_id AS "partiId",
  p.lot_no AS "lotNo", p.tedarikci_parti_no AS "tedarikciPartiNo", p.dokum_no AS "dokumNo", p.uretim_emri_id AS "partiEmirId",
  h.kaynak_konum_id AS "kaynakKonumId", h.hedef_konum_id AS "hedefKonumId", kk.kod AS "kaynakKonumKod", hk.kod AS "hedefKonumKod", h.miktar,
  h.onayli_eksi AS "onayliEksi", h.giris_kaynagi AS "girisKaynagi", h.cikis_nedeni AS "cikisNedeni", h.uretim_emri_id AS "uretimEmriId",
  h.geri_alinan_id AS "geriAlinanId", EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) AS "geriAlindi",
  EXISTS (SELECT 1 FROM stok_mal_kabul_satiri s WHERE s.hareket_id = h.id OR s.fason_cikis_hareket_id = h.id) AS "malKabulSatiriMi", h.kisi_id AS "kisiId", h.aciklama,
  h.kaynak_statu_id AS "kaynakStatuId", h.hedef_statu_id AS "hedefStatuId", h.kaynak_kalite_durumu AS "kaynakKaliteDurumu",
  h.hedef_kalite_durumu AS "hedefKaliteDurumu", h.hedef_parti_id AS "hedefPartiId", fs.fis_id AS "fisId", (SELECT f.no FROM stok_fis f WHERE f.id = fs.fis_id) AS "fisNo",
  hs.fis_id AS "hareketFisiId", (SELECT f.no FROM stok_hareket_fisi f WHERE f.id = hs.fis_id) AS "hareketFisiNo",
  ${HAREKET_AKISI} AS "akis", ${YAPILAN_IS_SQL} AS "is",
  (SELECT s.mal_kabul_id FROM stok_mal_kabul_satiri s WHERE s.hareket_id = h.id) AS "malKabulId",
  (SELECT m.no FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id WHERE s.hareket_id = h.id) AS "malKabulNo",
  (SELECT m.no FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id
    WHERE m.tur = 'baslangic' AND s.hareket_id IN (h.id, h.geri_alinan_id) LIMIT 1) AS "baslangicBelgeNo"`;
export const HAREKET_BAGLARI = `FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = h.parti_id LEFT JOIN stok_fis_satiri fs ON fs.hareket_id = h.id LEFT JOIN stok_hareket_fisi_satiri hs ON hs.hareket_id = h.id
  LEFT JOIN stok_konum kk ON kk.id = h.kaynak_konum_id LEFT JOIN stok_konum hk ON hk.id = h.hedef_konum_id`;
export const malzemeKaynagi = (ekKartlar = '') => `FROM (SELECT malzeme_id FROM stok_bakiye UNION SELECT malzeme_id FROM stok_malzeme_ayari${ekKartlar}) m
  LEFT JOIN stok_malzeme_ayari a ON a.malzeme_id = m.malzeme_id
  LEFT JOIN LATERAL ${KART_TOPLAMI_SQL('m.malzeme_id')} t ON true`;
export const MALZEME_KAYNAGI = malzemeKaynagi();
export const MAL_KABUL_SECIMI = `SELECT m.id, m.no, m.tur, m.irsaliye_no AS "irsaliyeNo", m.irsaliye_tarihi AS "irsaliyeTarihi", ${zamanMetni('m.zaman')} AS zaman, m.kisi_id AS "kisiId",
  (SELECT count(*)::int FROM stok_mal_kabul_satiri s WHERE s.mal_kabul_id = m.id) AS "satirSayisi",
  (SELECT count(*)::int FROM stok_mal_kabul_satiri s WHERE s.mal_kabul_id = m.id AND s.logo_durumu = 'fark_var') AS "farkSayisi",
  m.getiren, m.getiren_arac_id AS "getirenAracId", m.getiren_sofor_kisi_id AS "getirenSoforKisiId", m.musteri_firma_id AS "musteriFirmaId", m.duzeltilen_id AS "duzeltilenId", (SELECT d.id FROM stok_mal_kabul d WHERE d.duzeltilen_id = m.id) AS "duzeltenId",
  (SELECT count(DISTINCT s.malzeme_id)::int FROM stok_mal_kabul_satiri s WHERE s.mal_kabul_id = m.id) AS "malzemeSayisi"`;
// Bakiyenin hareket toplamına eşitliği (DEP-11): fark veren eksenler. Gece karşılaştırması (1692 a) aynı seçimi kaydeder.
export const DEFTER_FARKI_SECIMI = `WITH defter AS (
     SELECT malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, sum(etki) AS toplam FROM (
       SELECT malzeme_id, hedef_konum_id AS konum_id, COALESCE(hedef_parti_id, parti_id) AS parti_id, hedef_statu_id AS statu_id, COALESCE(hedef_kalite_durumu, 'serbest') AS kalite_durumu, miktar AS etki
         FROM stok_hareketi WHERE hedef_konum_id IS NOT NULL
       UNION ALL SELECT malzeme_id, kaynak_konum_id, parti_id, kaynak_statu_id, COALESCE(kaynak_kalite_durumu, 'serbest'), -miktar FROM stok_hareketi WHERE kaynak_konum_id IS NOT NULL) x
     GROUP BY malzeme_id, konum_id, parti_id, statu_id, kalite_durumu)
   SELECT COALESCE(b.malzeme_id, d.malzeme_id) AS malzeme_id, COALESCE(b.konum_id, d.konum_id) AS konum_id, COALESCE(b.parti_id, d.parti_id) AS parti_id,
     COALESCE(b.statu_id, d.statu_id) AS statu_id, COALESCE(b.kalite_durumu, d.kalite_durumu) AS kalite_durumu,
     COALESCE(b.miktar, 0) AS bakiye, COALESCE(d.toplam, 0) AS defter
   FROM stok_bakiye b FULL JOIN defter d ON d.malzeme_id = b.malzeme_id AND d.konum_id = b.konum_id AND d.parti_id IS NOT DISTINCT FROM b.parti_id
     AND d.statu_id IS NOT DISTINCT FROM b.statu_id AND d.kalite_durumu = b.kalite_durumu
   WHERE COALESCE(b.miktar, 0) <> COALESCE(d.toplam, 0)`;
export const TESLIM_SECIMI = `SELECT t.id, t.no, t.kaynak_kimligi AS "kaynakKimligi", t.malzeme_id AS "malzemeId", t.miktar, t.parti_id AS "partiId", t.statu_id AS "statuId",
  t.kalite_durumu AS "kaliteDurumu", t.kaynak_konum_id AS "kaynakKonumId", t.hedef_konum_id AS "hedefKonumId", t.uretim_emri_id AS "uretimEmriId", t.istek_id AS "istekId", t.aciklama, t.durum,
  t.alinan, t.red_nedeni AS "redNedeni", t.hareket_id AS "hareketId", t.gonderen_kisi_id AS "gonderenKisiId", t.kapatan_kisi_id AS "kapatanKisiId", t.alici_kisi_id AS "aliciKisiId",
  ${zamanMetni('t.gonderim')} AS gonderim, ${zamanMetni('t.kapanis')} AS kapanis, t.surum, t.okutarak, ${zamanMetni('t.itiraz_sonu')} AS "itirazSonu",
  t.itiraz_nedeni AS "itirazNedeni", t.itiraz_kisi_id AS "itirazKisiId", ${zamanMetni('t.itiraz_zamani')} AS "itirazZamani", t.iade_teslim_id AS "iadeTeslimId",
  t.is_emri_id AS "isEmriId" FROM stok_teslim t`;


// ---- Malzeme fişi (kart #492) ---------------------------------------------------------------------------------------------------------
// Fiş satırı değişince sayaç ve zaman ilerler; Logo giden kutusu zamanla süzer, sayaçla aynı değişikliği iki kez saymaz.
// 4604 (Risk M1): Logo ambarı atanmamış bölüm deposu ANA deposunun ambarını kullanır; ambar fişi, fiş satırı, kart karşılaştırması ve
// açılış farkı aynı kuralı okur. Bölüm depoları kendiliğinden açıldığı için bugün ANA'daki yer bölüme geçse de Logo ambarı değişmez.
export const etkinAmbarSql = (depo: string): string => `COALESCE(${depo}.logo_ambar_no, (SELECT ana.logo_ambar_no FROM stok_depo ana WHERE ana.kod = 'ANA'))`;
export const FIS_DEGISTI = 'degisiklik = f.degisiklik + 1, degisiklik_zamani = now()';
// 4760: Hareketin devreye alma fişi; tur verilirse yalnız o fiş.
export const devreyeFisiSql = (hareket: string, tur?: DevreyeFisiTuru): string => `EXISTS (SELECT 1 FROM stok_malzeme_fisi_hareketi dl JOIN stok_malzeme_fisi df ON df.id = dl.fis_id
  WHERE dl.hareket_id = ${hareket}.id AND ${tur === undefined ? 'df.devreye_alma_id IS NOT NULL' : `df.tur = '${tur}'`})`;
export async function malzemeFisineBagla(db: Db, hareketId: number, h: HareketYeni): Promise<void> {
  const bag = hareketinFisBagi(h);
  if (bag === null) return;
  if (bag.tur === 'geri_alma') {
    await db.sorgu(
      `WITH o AS (SELECT fis_id FROM stok_malzeme_fisi_hareketi WHERE hareket_id = $2),
         u AS (UPDATE stok_malzeme_fisi f SET ${FIS_DEGISTI} FROM o WHERE f.id = o.fis_id RETURNING f.id)
       INSERT INTO stok_malzeme_fisi_hareketi (hareket_id, fis_id) SELECT $1, id FROM u`, [hareketId, h.geriAlinanId]);
    return;
  }
  if ('devreyeAlmaId' in bag) {
    await db.sorgu(
      `WITH u AS (INSERT INTO stok_malzeme_fisi AS f (tur, devreye_alma_id, degisiklik) VALUES ($1, $2, 1)
         ON CONFLICT (devreye_alma_id, tur) WHERE devreye_alma_id IS NOT NULL DO UPDATE SET ${FIS_DEGISTI} RETURNING f.id)
       INSERT INTO stok_malzeme_fisi_hareketi (hareket_id, fis_id) SELECT $3, id FROM u`, [bag.tur, bag.devreyeAlmaId, hareketId]);
    return;
  }
  if ('uretimEmriId' in bag) {
    await db.sorgu(
      `WITH u AS (INSERT INTO stok_malzeme_fisi AS f (tur, uretim_emri_id, degisiklik) VALUES ($1, $2, 1)
         ON CONFLICT (uretim_emri_id, tur) WHERE uretim_emri_id IS NOT NULL DO UPDATE SET ${FIS_DEGISTI} RETURNING f.id)
       INSERT INTO stok_malzeme_fisi_hareketi (hareket_id, fis_id) SELECT $3, id FROM u`, [bag.tur, bag.uretimEmriId, hareketId]);
    return;
  }
  // Ambar fişi yalnız iki deponun (etkin) Logo ambarı tanımlı ve farklıyken açılır; aynı ambarda taşıma Logo'yu ilgilendirmez.
  const ambar = bag.tur === 'ambar_adayi';
  await db.sorgu(
    `WITH u AS (INSERT INTO stok_malzeme_fisi AS f (tur, islem_kimligi, degisiklik)
         SELECT $1, pg_current_xact_id(), 1
          WHERE NOT $3::boolean OR EXISTS (
            SELECT 1 FROM stok_konum kk JOIN stok_depo kd ON kd.id = kk.depo_id, stok_konum hk JOIN stok_depo hd ON hd.id = hk.depo_id
             WHERE kk.id = $4 AND hk.id = $5 AND ${etkinAmbarSql('kd')} IS NOT NULL AND ${etkinAmbarSql('hd')} IS NOT NULL AND ${etkinAmbarSql('kd')} <> ${etkinAmbarSql('hd')})
         ON CONFLICT (islem_kimligi, tur) WHERE islem_kimligi IS NOT NULL DO UPDATE SET ${FIS_DEGISTI} RETURNING f.id)
     INSERT INTO stok_malzeme_fisi_hareketi (hareket_id, fis_id) SELECT $2, id FROM u`,
    [ambar ? 'ambar' : bag.tur, hareketId, ambar, h.kaynakKonumId, h.hedefKonumId]);
}
// Lotun sahibi müşteri mi (5459). parti: lot kimliği veren SQL ifadesi.
export const musterininLotu = (parti: string): string => `EXISTS (SELECT 1 FROM stok_parti_sahibi ps WHERE ps.parti_id = ${parti})`;
