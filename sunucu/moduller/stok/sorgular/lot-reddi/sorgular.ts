import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { KARAR_ICIN_ALINDI, KARARLA_KALKTI, LOT_REDDI, LOT_REDDI_KALKTI, RET_KALKINCA_VERILDI } from '../../red-paylari-kurallar.ts';
import { EMIRLI_AKIS_SQL } from '../uretim/sorgular.ts';

export { KARARLA_KALKTI, LOT_REDDI, LOT_REDDI_KALKTI };

// Partinin lotu hatalı ayrılan parçanındır (bölünmüşü de).
const HATALI_LOTU = (parti: string): string =>
  `COALESCE((SELECT hr.hatali_kaydi_id IS NOT NULL OR EXISTS (SELECT 1 FROM stok_refakat_partisi y WHERE y.bolunen_refakat_partisi_id = hr.id)
     FROM stok_parti hp JOIN stok_refakat_partisi hr ON hr.id = hp.refakat_partisi_id WHERE hp.id = ${parti}), false)`;

// Emirlerin konumdaki serbest parçası, malzeme, parti ve statü başına (emirlerin ilkinin kendi lotu önce; sonra
// önceki operasyonda sayılmış parça, işlenmemiş ham maddeden önce; sonra en eski giriş). Emrin partisindeki parça bakiyenin kendisidir;
// emirsiz partidekini (satın alma lotu ya da partisiz) emrin hareketleri ve yoldaki teslimi verir. İkisi de satırın yoldaki teslimlerden kalanını
// aşmaz; başka emrin partisi girmez. aile: emrinKonumdakiNeti'ndeki gibi, kardeş kolun fazladan aldığı düşülür.
const emrinNeti = (kalite: 'serbest' | 'sartli'): string => `WITH e AS (
       SELECT CASE WHEN a.emir = ANY($3::int[]) THEN NULL ELSE x.birim END AS birim, a.malzeme, a.parti, a.statu, sum(a.m) AS m
         FROM (${EMIRLI_AKIS_SQL}) a LEFT JOIN unnest($4::int[], $5::int[]) AS x(emir, birim) ON x.emir = a.emir
        WHERE a.konum = $2 AND a.kalite = '${kalite}' AND a.emir = ANY($3::int[] || $4::int[]) GROUP BY 1, 2, 3, 4),
     n AS (SELECT malzeme, parti, statu, sum(CASE WHEN birim IS NULL THEN m ELSE LEAST(m, 0) END) AS m FROM e GROUP BY 1, 2, 3)
`;
export interface EmirSerbesti { malzemeId: number; partiId: number | null; statuId: number | null; miktar: string }
export const konumdakiEmirSerbesti = (
  db: Db, konumId: number, malzemeIdler: readonly number[], emirler: readonly number[], aile: readonly { emirId: number; birimId: number }[], kalite: 'serbest' | 'sartli' = 'serbest',
): Promise<EmirSerbesti[]> =>
  db.sorgu(
    `${emrinNeti(kalite)}
     SELECT x.malzeme_id AS "malzemeId", x.parti_id AS "partiId", x.statu_id AS "statuId", x.m::text AS miktar FROM (
       SELECT b.id, b.ilk_giris, COALESCE(p.uretim_emri_id = ($3::int[])[1], false) AS kendi, b.malzeme_id, b.parti_id, b.statu_id,
              LEAST(CASE WHEN p.uretim_emri_id IS NULL THEN COALESCE(n.m, 0) ELSE b.miktar END,
                    b.miktar - COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                                           AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0)) AS m
         FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id
         LEFT JOIN n ON n.malzeme = b.malzeme_id AND n.parti IS NOT DISTINCT FROM b.parti_id AND n.statu IS NOT DISTINCT FROM b.statu_id
        WHERE b.konum_id = $2 AND b.malzeme_id = ANY($1::int[]) AND b.kalite_durumu = '${kalite}' AND b.miktar > 0
          AND (p.uretim_emri_id IS NULL OR p.uretim_emri_id = ANY($3::int[]))) x WHERE x.m > 0 ORDER BY x.kendi DESC, x.statu_id IS NULL, x.ilk_giris, x.id`, [malzemeIdler, konumId, emirler, aile.map((a) => a.emirId), aile.map((a) => a.birimId)]);
// 5383: emirlerin parçasının durduğu ya da geldiği kırmızı satırlar. net: emirlerin satırdaki serbest neti; parça kırmızıya emir yazılmadan çevrildiyse düşmez.
export interface EmirKirmizisi { malzemeId: number; partiId: number; statuId: number | null; emrinLotu: boolean; hatalinin: boolean; net: string }
export const konumdakiEmirKirmizisi = (
  db: Db, konumId: number, malzemeIdler: readonly number[], emirler: readonly number[], aile: readonly { emirId: number; birimId: number }[],
): Promise<EmirKirmizisi[]> =>
  db.sorgu(
    `${emrinNeti('serbest')}
     SELECT b.malzeme_id AS "malzemeId", b.parti_id::int AS "partiId", b.statu_id AS "statuId", p.uretim_emri_id IS NOT NULL AS "emrinLotu", ${HATALI_LOTU('b.parti_id')} AS hatalinin, COALESCE(n.m, 0)::text AS net
       FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
       LEFT JOIN n ON n.malzeme = b.malzeme_id AND n.parti = b.parti_id AND n.statu IS NOT DISTINCT FROM b.statu_id
      WHERE b.konum_id = $2 AND b.malzeme_id = ANY($1::int[]) AND b.kalite_durumu = 'red' AND b.miktar > 0
        AND (p.uretim_emri_id IS NULL OR p.uretim_emri_id = ANY($3::int[])) ORDER BY b.ilk_giris, b.id`, [malzemeIdler, konumId, emirler, aile.map((a) => a.emirId), aile.map((a) => a.birimId)]);
// İşlerin lotlarında bu hâldeki kırmızı parça; hatalı ayrılanlar (-H) girmez.
export const aileninKirmizisi = async (db: Db, emirler: readonly number[], malzemeId: number, statuId: number | null): Promise<string> =>
  (await db.sorgu<{ m: string }>(
    `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = $2 AND b.statu_id IS NOT DISTINCT FROM $3::int AND b.kalite_durumu = 'red' AND b.miktar > 0 AND p.uretim_emri_id = ANY($1::int[]) AND NOT ${HATALI_LOTU('b.parti_id')}`,
    [emirler, malzemeId, statuId]))[0]!.m;
// 5383: verilen retle reddedilirken uygunsuzluktan çekilmiş parça ve ret kalkınca uygunsuzluğa geri verilmişi.
export interface ReddeCekilen { id: number; partiId: number; statuId: number | null; uretimEmriId: number | null; miktar: string }
export const reddeCekilenler = (db: Db, konumId: number, partiIdler: readonly number[], ret: string): Promise<ReddeCekilen[]> =>
  db.sorgu(
    `SELECT h.id::int, h.parti_id::int AS "partiId", h.kaynak_statu_id AS "statuId", h.uretim_emri_id AS "uretimEmriId", h.miktar::text FROM stok_hareketi h
      WHERE h.parti_id = ANY($2::bigint[]) AND h.kaynak_konum_id = $1 AND h.kaynak_kalite_durumu = 'red' AND h.hedef_kalite_durumu = 'serbest' AND starts_with(h.aciklama, $3) ORDER BY h.id`,
    [konumId, partiIdler, `${KARAR_ICIN_ALINDI} · ${ret}`]);
export const uygunsuzlugaDonenler = (db: Db, konumId: number, partiIdler: readonly number[]): Promise<ReddeCekilen[]> =>
  db.sorgu(
    `SELECT h.id::int, h.parti_id::int AS "partiId", h.kaynak_statu_id AS "statuId", h.uretim_emri_id AS "uretimEmriId", h.miktar::text FROM stok_hareketi h
      WHERE h.parti_id = ANY($2::bigint[]) AND h.kaynak_konum_id = $1 AND h.hedef_kalite_durumu = 'red' AND starts_with(h.aciklama, $3) ORDER BY h.id`,
    [konumId, partiIdler, RET_KALKINCA_VERILDI]);
// 5383: konumun kırmızı satırından başka yere, başka lota ya da stoktan (stoktan) çıkan parça; geri alınmış çıkış sayılmaz.
// hedefPartiId: aynı yerde ve operasyonda geçtiği öteki lot; hatalı ayrılanın lotuysa hataliya. Başka yere gittiyse null.
export interface KirmizidanCikan { hareketId: number; partiId: number; statuId: number | null; miktar: string; stoktan: boolean; hedefPartiId: number | null; hataliya: boolean; sarfEden: number | null; emirId: number | null; zaman: string }
export const kirmizidanCikanlar = (db: Db, konumId: number, partiIdler: readonly number[]): Promise<KirmizidanCikan[]> =>
  db.sorgu(
    `SELECT h.id::int AS "hareketId", h.parti_id::int AS "partiId", h.kaynak_statu_id AS "statuId", h.miktar::text, h.hedef_konum_id IS NULL AS stoktan, CASE WHEN h.cikis_nedeni = 'uretime_sarf' THEN h.uretim_emri_id END AS "sarfEden",
            CASE WHEN h.hedef_konum_id = $1 AND h.hedef_statu_id IS NOT DISTINCT FROM h.kaynak_statu_id THEN h.hedef_parti_id END::int AS "hedefPartiId",
            h.hedef_parti_id <> h.parti_id AND ${HATALI_LOTU('h.hedef_parti_id')} AS hataliya, h.uretim_emri_id AS "emirId", h.zaman::text AS zaman FROM stok_hareketi h
      WHERE h.parti_id = ANY($2::bigint[]) AND h.kaynak_konum_id = $1 AND h.kaynak_kalite_durumu = 'red'
        AND (h.hedef_konum_id IS DISTINCT FROM $1 OR COALESCE(h.hedef_parti_id, h.parti_id) <> h.parti_id)
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [konumId, partiIdler]);
// Emirlerin konumda verilen andan önce lot reddiyle red olmuş, bugüne kadar kalkmamış parçası; malzeme ve statü başına.
export interface StatuMiktari { malzemeId: number; statuId: number | null; miktar: string }
export const lotReddiNetleri = (db: Db, konumId: number, malzemeIdler: readonly number[], emirler: readonly number[], once: string): Promise<StatuMiktari[]> =>
  db.sorgu(
    `SELECT h.malzeme_id AS "malzemeId", h.hedef_statu_id AS "statuId", sum(CASE WHEN h.hedef_kalite_durumu = 'red' THEN h.miktar ELSE -h.miktar END)::text AS miktar
       FROM stok_hareketi h
      WHERE h.malzeme_id = ANY($1::int[]) AND h.hedef_konum_id = $2 AND h.kaynak_konum_id = $2 AND h.uretim_emri_id = ANY($3::int[]) AND h.aciklama LIKE '${LOT_REDDI}%'
        AND (h.zaman < $4::timestamptz OR h.hedef_kalite_durumu <> 'red') GROUP BY 1, 2`, [malzemeIdler, konumId, emirler, once]);
// Kolun parçası ayrılmadan önce kök emrin lot reddiyle red olmuş, bugüne kadar kalkmamış parçası; kol, malzeme ve statü başına.
export const koklerinLotReddi = (db: Db, malzemeIdler: readonly number[], kollar: readonly { emirId: number; kokEmirId: number; bekleyen: string }[]): Promise<(StatuMiktari & { emirId: number })[]> =>
  db.sorgu(
    `SELECT k.kol AS "emirId", h.malzeme_id AS "malzemeId", h.hedef_statu_id AS "statuId", sum(CASE WHEN h.hedef_kalite_durumu = 'red' THEN h.miktar ELSE -h.miktar END)::text AS miktar
       FROM unnest($2::int[], $3::int[], $4::timestamptz[]) AS k(kol, kok, zaman) JOIN stok_hareketi h ON h.uretim_emri_id = k.kok
      WHERE h.malzeme_id = ANY($1::int[]) AND h.hedef_konum_id = h.kaynak_konum_id AND h.aciklama LIKE '${LOT_REDDI}%'
        AND (h.zaman < k.zaman OR h.hedef_kalite_durumu <> 'red') GROUP BY 1, 2, 3`, [malzemeIdler, kollar.map((k) => k.emirId), kollar.map((k) => k.kokEmirId), kollar.map((k) => k.bekleyen)]);
// 5641: planlamanın böldüğü kolun üst işinde, bölmeden önce lot reddiyle red olmuş ve üst işin kaldırmadığı parça; kalkan: kolun kendi kararlarıyla
// kaldırdığı, sonraki kendi reddi düşülmüş.
export const planlamaKollarininReddi = (db: Db, malzemeIdler: readonly number[], kollar: readonly { emirId: number; ustEmirId: number; sinir: string }[]): Promise<(StatuMiktari & { emirId: number; ustEmirId: number; kalkan: string })[]> =>
  db.sorgu(
    `WITH k AS (SELECT * FROM unnest($2::int[], $3::int[], $4::timestamptz[]) AS k(kol, ust, zaman)),
     h AS (SELECT h.uretim_emri_id AS emir, h.malzeme_id AS malzeme, h.hedef_statu_id AS statu, h.zaman, h.hedef_kalite_durumu = 'red' AS ret, CASE WHEN h.hedef_kalite_durumu = 'red' THEN h.miktar ELSE -h.miktar END AS m
             FROM stok_hareketi h WHERE h.malzeme_id = ANY($1::int[]) AND h.uretim_emri_id = ANY($2::int[] || $3::int[]) AND h.hedef_konum_id = h.kaynak_konum_id AND h.aciklama LIKE '${LOT_REDDI}%')
     SELECT k.kol AS "emirId", k.ust AS "ustEmirId", h.malzeme AS "malzemeId", h.statu AS "statuId", sum(h.m)::text AS miktar,
            GREATEST(-COALESCE((SELECT sum(o.m) FROM h o WHERE o.emir = k.kol AND o.malzeme = h.malzeme AND o.statu IS NOT DISTINCT FROM h.statu), 0), 0)::text AS kalkan
       FROM k JOIN h ON h.emir = k.ust WHERE h.zaman < k.zaman OR NOT h.ret GROUP BY 1, 2, 3, 4 HAVING sum(h.m) > 0 ORDER BY 1, 2`, [malzemeIdler, kollar.map((k) => k.emirId), kollar.map((k) => k.ustEmirId), kollar.map((k) => k.sinir)]);
// Emirlerin bu kartlarda stok hareketi var mı; yoksa parçaları stokta izlenmiyordur.
export const emirlerinHareketiVarMi = async (db: Db, malzemeIdler: readonly number[], emirler: readonly number[]): Promise<boolean> =>
  (await db.tek('SELECT 1 FROM stok_hareketi WHERE malzeme_id = ANY($1::int[]) AND uretim_emri_id = ANY($2::int[]) LIMIT 1', [malzemeIdler, emirler])) !== null;
// Emirlerin konumdan kendi hareketleriyle aldığı (sarf, gönderim, kendi lotuna devir) malzeme ve statü başına.
export const kollarinAldigi = (db: Db, konumId: number, malzemeIdler: readonly number[], emirler: readonly number[]): Promise<StatuMiktari[]> =>
  db.sorgu(
    `SELECT n.malzeme AS "malzemeId", n.statu AS "statuId", sum(-n.m)::text AS miktar FROM (
       SELECT a.malzeme, a.statu, sum(a.m) AS m FROM (${EMIRLI_AKIS_SQL}) a
        WHERE a.konum = $2 AND a.emir = ANY($3::int[]) GROUP BY a.emir, a.malzeme, a.parti, a.statu, a.kalite HAVING sum(a.m) < 0) n GROUP BY 1, 2`, [malzemeIdler, konumId, emirler]);
// 5572: lotun kendi kabullerinin, son reddinden beri kaldırdığı kırmızı; malzeme ve statü başına. redler, kalkanlar: lotun kendi kararlarının başlıkları.
// Aynı parçalarda başka lotun da (bölünmüş işin öteki payı, kol) reddi yoksa null: kırmızının hepsi bu lotundur. bolunmus (5625): lot reddedildikten sonra iş
// bölündüyse kolun parçası da bu lotun reddindedir; kolun kendi reddi olmasa da lot yalnız kendi adedini kaldırır.
export async function lotunKalkani(db: Db, konumId: number, malzemeIdler: readonly number[], emirler: readonly number[], redler: readonly string[], kalkanlar: readonly string[], bolunmus: boolean): Promise<StatuMiktari[] | null> {
  const satirlar = await db.sorgu<{ malzemeId: number; statuId: number | null; kendi: boolean; ret: boolean; miktar: string }>(
    `WITH h AS (
       SELECT h.id, h.malzeme_id, h.hedef_statu_id, h.miktar, h.hedef_kalite_durumu = 'red' AS ret, EXISTS (SELECT 1 FROM unnest($4::text[]) AS r(baslik) WHERE starts_with(h.aciklama, r.baslik)) AS kendi
         FROM stok_hareketi h
        WHERE h.malzeme_id = ANY($1::int[]) AND h.hedef_konum_id = $2 AND h.kaynak_konum_id = $2 AND h.uretim_emri_id = ANY($3::int[]) AND h.aciklama LIKE '${LOT_REDDI}%')
     SELECT malzeme_id AS "malzemeId", hedef_statu_id AS "statuId", kendi, ret, sum(miktar)::text AS miktar FROM h
      WHERE ret OR (kendi AND id > COALESCE((SELECT max(id) FROM h WHERE ret AND kendi), 0)) GROUP BY 1, 2, 3, 4`, [malzemeIdler, konumId, emirler, [...redler, ...kalkanlar]]);
  return bolunmus || satirlar.some((x) => x.ret && !x.kendi) ? satirlar.filter((x) => !x.ret).map(({ malzemeId, statuId, miktar }) => ({ malzemeId, statuId, miktar })) : null;
}
// 5759: emrin hatalı ayrılan parçalarında lotun kırmızısından çıkan pay: kırmızıdan ayrılan, eksi lota kırmızı dönen. Hurdanınki dönse de aynı kararda çıkar. Kısmi kararda bölünen lot kaydını yeni lotlara bırakır, o da sayılır.
export const kirmizidanAyrilanlar = (db: Db, konumId: number, malzemeIdler: readonly number[], emirId: number): Promise<{ malzemeId: number; miktar: string }[]> =>
  db.sorgu(
    `WITH p AS (SELECT p.id, r.kalite_karari AS karar FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id WHERE r.uretim_emri_id = $3
       AND (r.hatali_kaydi_id IS NOT NULL OR EXISTS (SELECT 1 FROM stok_refakat_partisi k WHERE k.bolunen_refakat_partisi_id = r.id AND k.hatali_kaydi_id IS NOT NULL)))
     SELECT h.malzeme_id AS "malzemeId", sum(CASE WHEN h.hedef_parti_id IN (SELECT id FROM p) THEN h.miktar ELSE -h.miktar END)::text AS miktar FROM stok_hareketi h
      WHERE h.tur = 'transfer' AND h.malzeme_id = ANY($1::int[])
        AND (h.kaynak_konum_id = $2 AND h.kaynak_kalite_durumu = 'red' AND h.hedef_parti_id IN (SELECT id FROM p) AND h.parti_id NOT IN (SELECT id FROM p)
          OR h.hedef_konum_id = $2 AND h.hedef_kalite_durumu = 'red' AND h.parti_id IN (SELECT id FROM p WHERE karar IS DISTINCT FROM 'hurda') AND h.hedef_parti_id NOT IN (SELECT id FROM p))
      GROUP BY h.malzeme_id`, [malzemeIdler, konumId, emirId]);
// Sayımı geri alınıp konuma, sayımdan önceki hâline dönen parça, eskiden yeniye.
export const sayimdanDonenler = (db: Db, konumId: number, malzemeId: number, emirId: number): Promise<{ malzemeId: number; miktar: string; zaman: string; serbest: boolean }[]> =>
  db.sorgu(
    `SELECT h.malzeme_id AS "malzemeId", h.miktar::text AS miktar, h.hedef_kalite_durumu <> 'red' AS serbest, (extract(epoch FROM h.zaman) * 1000000)::bigint::text AS zaman FROM stok_hareketi h
      WHERE h.malzeme_id = $1 AND h.hedef_konum_id = $2 AND h.uretim_emri_id = $3 AND (h.kaynak_konum_id IS NULL OR h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id) ORDER BY h.id`, [malzemeId, konumId, emirId]);
// 5625: emrin konumdaki lot retleri ve reddi kaldıran hareketleri, yazılış sırasıyla. once: hareket verilen andan (işin bölünmesinden) önce mi.
export const lotReddiHareketleri = (db: Db, konumId: number, malzemeIdler: readonly number[], emirId: number, an: string): Promise<(StatuMiktari & { ret: boolean; once: boolean; zaman: string; aciklama: string })[]> =>
  db.sorgu(
    `SELECT h.malzeme_id AS "malzemeId", h.hedef_statu_id AS "statuId", h.miktar::text AS miktar, h.hedef_kalite_durumu = 'red' AS ret, h.zaman < $4::timestamptz AS once, (extract(epoch FROM h.zaman) * 1000000)::bigint::text AS zaman, h.aciklama
       FROM stok_hareketi h
      WHERE h.malzeme_id = ANY($1::int[]) AND h.hedef_konum_id = $2 AND h.kaynak_konum_id = $2 AND h.uretim_emri_id = $3 AND h.aciklama LIKE '${LOT_REDDI}%' ORDER BY h.id`, [malzemeIdler, konumId, emirId, an]);
export const mikrosaniye = async (db: Db, an: string): Promise<bigint> =>
  BigInt((await db.tek<{ m: string }>('SELECT (extract(epoch FROM $1::timestamptz) * 1000000)::bigint::text AS m', [an]))!.m);
// 5708: üretim lotu akışında bölme anında kolun kendi lotuna geçen yeşil parça, malzeme başına. an: kolun açılışı, mikrosaniye.
export const bolmedeGecen = (db: Db, malzemeIdler: readonly number[], kolEmirId: number, an: bigint): Promise<{ malzemeId: number; miktar: string }[]> =>
  db.sorgu(
    `SELECT h.malzeme_id AS "malzemeId", sum(h.miktar)::text AS miktar
       FROM stok_hareketi h JOIN stok_parti p ON p.id = h.hedef_parti_id
      WHERE h.malzeme_id = ANY($1::int[]) AND h.uretim_emri_id = $2 AND h.tur = 'transfer' AND p.uretim_emri_id = $2 AND h.parti_id <> h.hedef_parti_id
        AND h.hedef_kalite_durumu IN ('serbest', 'sartli') AND (extract(epoch FROM h.zaman) * 1000000)::bigint = $3::bigint
      GROUP BY h.malzeme_id`, [malzemeIdler, kolEmirId, String(an)]);
// Emirlerin bir konumda lot reddiyle red olmuş ve hâlâ orada red duran parçası, malzeme, parti ve statü başına (en eski giriş önce). Reddin kalkan
// kısmı düşülür. kararin (5597): kaydına geri verilip aynı kararla sayılan parça satırdan gitmiştir, başka neden sayılmaz.
// akis (5597): emirlerin bıraktığından çok aldığı kırmızı kimsenin adına yazılmamıştır, sonraki reddinden düşülmez. baskaSiniri (5597): başka nedenle kırmızı parça, yerin kırmızısının sonradan indiği en düşük adedi aşamaz; geri alınan ve hatalıya giden çıkış sayılmadan. Satıra başka nedenle red giren miktar (NCR, ilk parça reddi, red olarak taşınan) ayırt edilemediğinden red kalır: satırdan önce
// o düşülür; çıkışı geri alınan red yeni red sayılmaz. redler: yalnız açıklaması bu başlıklardan biriyle başlayan retlerin kızarttığı kadar (4816); verilmezse bütün lot retleri.
// 5573: soy, aynı kök lottan bölünmüş ve emirlerin olan partilerdir. Numara değişince ret hareketi eski lotta kalır; reddin, duran ve baska bu yüzden soyun
// aynı operasyondaki bütün satırlarınındır. Hatalı ayrılanın lotu soyda değildir: gidişi de dönüşü de ne ret ne başka nedendir.
// reddin: retlerin hâlâ red duran kısmının üst sınırı. duran: yoldaki teslime ayrılmamış red. baska: başka nedenle red giren net miktar. satirDurani,
// satirBaskasi: yalnız bu satırınki. soyPartileri: soyun bugün boş olanları da. havuz (5572): kabul edildikten sonra adımda sayılan parça kırmızı
// kalıp çıktıya geçer; adımın girdisi ile çıktısı tek satır gibi hesaplanır, aralarındaki geçiş ne ret ne başka nedendir. Çıktı başka kartsa (son adımın
// ürünü) sarf edilenden çok kırmızı giren ve başka kırmızı malzemeyle yapılan yine başka nedendir. havuzYerleri: satırın havuzundaki lot ve operasyonlar.
export interface LotReddiKalani { malzemeId: number; partiId: number | null; statuId: number | null; miktar: string }
export interface LotReddiSatiri { malzemeId: number; partiId: number | null; statuId: number | null; reddin: string; duran: string; baska: string; baskaSiniri: string | null; satirDurani: string; satirBaskasi: string; soyPartileri: number[]; havuzYerleri: { partiId: number; statuId: number | null }[] | null }
export type HavuzYeri = Pick<LotReddiKalani, 'malzemeId' | 'statuId'>;
const HAVUZDA = (malzeme: string, statu: string): string => `EXISTS (SELECT 1 FROM unnest($5::int[], $6::int[]) AS y(malzeme, statu) WHERE y.malzeme = ${malzeme} AND y.statu IS NOT DISTINCT FROM ${statu})`;
export const lotReddiKalanlari = (db: Db, konumId: number, malzemeIdler: readonly number[], emirler: readonly number[], redler: readonly string[] | null = null, havuz: readonly HavuzYeri[] = []): Promise<LotReddiSatiri[]> =>
  db.sorgu(
    `WITH kapsam AS (SELECT count(DISTINCT m) > 1 AS urunlu FROM unnest($5::int[]) AS y(m)),
     akis AS (
       SELECT y.malzeme, y.parti, y.statu, sum(y.m) - LEAST(min(y.yuruyen), 0) AS m
         FROM (SELECT a.malzeme, a.parti, a.statu, a.m, sum(a.m) OVER (PARTITION BY a.malzeme, a.parti, a.statu ORDER BY a.id) AS yuruyen FROM (${EMIRLI_AKIS_SQL}) a
                WHERE a.konum = $2 AND a.kalite = 'red' AND a.emir = ANY($3::int[])) y GROUP BY 1, 2, 3),
     sarf AS (
       SELECT h.parti_id AS parti, h.is_emri_id, h.miktar, ${HAVUZDA('h.malzeme_id', 'h.kaynak_statu_id')} AS havuzda FROM stok_hareketi h
        WHERE (SELECT urunlu FROM kapsam) AND h.uretim_emri_id = ANY($3::int[]) AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.kaynak_konum_id = $2 AND h.kaynak_kalite_durumu = 'red'
          AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)),
     urun AS (
       SELECT h.id, h.miktar, EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) AS geri_alinan FROM stok_hareketi h
        WHERE (SELECT urunlu FROM kapsam) AND h.uretim_emri_id = ANY($3::int[]) AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND h.hedef_konum_id = $2 AND h.hedef_kalite_durumu = 'red'
          AND ${HAVUZDA('h.malzeme_id', 'h.hedef_statu_id')}),
     u AS (
       SELECT GREATEST(g.m - s.havuzdan, LEAST(g.m, s.oteki), 0) AS baska FROM (SELECT COALESCE(sum(miktar) FILTER (WHERE NOT geri_alinan), 0) AS m FROM urun) g,
              (SELECT COALESCE(sum(miktar) FILTER (WHERE havuzda), 0) AS havuzdan,
                      COALESCE(sum(miktar) FILTER (WHERE NOT havuzda AND is_emri_id IN (SELECT is_emri_id FROM sarf WHERE havuzda)), 0) AS oteki FROM sarf) s),
     soylar AS (
       SELECT p.id AS parti, min(p.id) OVER (PARTITION BY p.malzeme_id, COALESCE(r.kok_refakat_partisi_id, r.id)) AS soy
         FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
        WHERE p.malzeme_id = ANY($1::int[]) AND p.uretim_emri_id = ANY($3::int[]) AND NOT ${HATALI_LOTU('p.id')} AND NOT (SELECT urunlu FROM kapsam)
       UNION ALL
       SELECT p.id, min(p.id) OVER () FROM stok_parti p
        WHERE (SELECT urunlu FROM kapsam) AND p.malzeme_id = ANY($1::int[]) AND CASE WHEN p.uretim_emri_id IS NULL THEN p.id IN (SELECT parti FROM sarf WHERE havuzda) ELSE p.uretim_emri_id = ANY($3::int[]) AND NOT ${HATALI_LOTU('p.id')} END),
     h0 AS (
       SELECT h.id, h.malzeme_id AS malzeme, h.parti_id AS parti, COALESCE(s.soy, h.parti_id) AS soy, h.uretim_emri_id AS emir, h.miktar,
              CASE WHEN h.hedef_konum_id = $2 AND h.hedef_kalite_durumu = 'red' THEN h.hedef_statu_id ELSE h.kaynak_statu_id END AS statu,
              CASE WHEN h.hedef_konum_id = $2 AND h.hedef_kalite_durumu = 'red' THEN 1 ELSE -1 END AS yon,
              (h.kaynak_konum_id IS NOT DISTINCT FROM h.hedef_konum_id AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id) AS yerinde,
              COALESCE(h.aciklama LIKE '${LOT_REDDI}%', false) AS lot,
              EXISTS (SELECT 1 FROM unnest($4::text[]) AS r(baslik) WHERE starts_with(h.aciklama, r.baslik)) AS bu_ret
         FROM stok_hareketi h LEFT JOIN soylar s ON s.parti = h.parti_id
        WHERE h.malzeme_id = ANY($1::int[]) AND ((h.hedef_konum_id = $2 AND h.hedef_kalite_durumu = 'red') OR (h.kaynak_konum_id = $2 AND h.kaynak_kalite_durumu = 'red'))
          AND NOT (h.hedef_konum_id IS NOT DISTINCT FROM h.kaynak_konum_id AND (h.hedef_statu_id IS NOT DISTINCT FROM h.kaynak_statu_id OR (${HAVUZDA('h.malzeme_id', 'h.hedef_statu_id')} AND ${HAVUZDA('h.malzeme_id', 'h.kaynak_statu_id')}))
                   AND h.hedef_kalite_durumu IS NOT DISTINCT FROM h.kaynak_kalite_durumu)
          AND NOT (h.hedef_parti_id IS DISTINCT FROM h.parti_id AND h.hedef_parti_id IS NOT NULL AND ${HATALI_LOTU('h.hedef_parti_id')})
          AND NOT (h.hedef_konum_id IS NOT DISTINCT FROM $2 AND h.hedef_kalite_durumu = 'red'
                   AND EXISTS (SELECT 1 FROM stok_hareketi c WHERE c.id = h.geri_alinan_id AND c.kaynak_konum_id = $2 AND c.kaynak_kalite_durumu = 'red' AND c.hedef_konum_id IS DISTINCT FROM $2))
          AND h.id NOT IN (SELECT id FROM urun)),
     kararin AS (
       SELECT min(v.id) AS id, v.malzeme, v.parti, v.soy, NULL::int AS emir, LEAST(sum(v.miktar), (
                SELECT COALESCE(sum(c.miktar), 0) FROM stok_hareketi c JOIN stok_hareket_fisi_satiri cs ON cs.hareket_id = c.id JOIN stok_hareket_fisi cf ON cf.id = cs.fis_id
                 WHERE cf.islem_kimligi = f.islem_kimligi AND c.id > min(v.id) AND c.malzeme_id = v.malzeme AND c.parti_id IS NOT DISTINCT FROM v.parti AND c.kaynak_konum_id = $2 AND c.kaynak_kalite_durumu = 'red'
                   AND c.kaynak_statu_id IS NOT DISTINCT FROM v.statu AND NOT (c.hedef_konum_id IS NOT DISTINCT FROM $2 AND c.hedef_statu_id IS NOT DISTINCT FROM v.statu)
                   AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = c.id))) AS miktar,
              v.statu, -1 AS yon, true AS yerinde, false AS lot, false AS bu_ret
         FROM h0 v JOIN stok_hareketi hv ON hv.id = v.id JOIN stok_hareket_fisi_satiri s ON s.hareket_id = v.id JOIN stok_hareket_fisi f ON f.id = s.fis_id
        WHERE v.yon > 0 AND NOT v.lot AND hv.aciklama LIKE '%${KARARLA_KALKTI}%' GROUP BY v.malzeme, v.parti, v.soy, v.statu, f.islem_kimligi),
     h AS (SELECT a.*, ${HAVUZDA('a.malzeme', 'a.statu')} AS havuzda FROM (SELECT * FROM h0 UNION ALL SELECT * FROM kararin WHERE miktar > 0) a),
     kirmizi AS (
       SELECT h.id, h.malzeme_id AS malzeme, COALESCE(s.soy, y.parti) AS soy, y.statu, y.m, 0 AS baska
         FROM stok_hareketi h CROSS JOIN LATERAL (
           SELECT h.parti_id AS parti, h.kaynak_statu_id AS statu, -h.miktar AS m
            WHERE h.kaynak_konum_id = $2 AND h.kaynak_kalite_durumu = 'red' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
           UNION ALL
           SELECT COALESCE(h.hedef_parti_id, h.parti_id), h.hedef_statu_id, h.miktar WHERE h.hedef_konum_id = $2 AND h.hedef_kalite_durumu = 'red') y
         LEFT JOIN soylar s ON s.parti = y.parti
        WHERE h.malzeme_id = ANY($1::int[])
       UNION ALL
       SELECT id, malzeme, soy, statu, 0, yon * miktar FROM h WHERE NOT havuzda AND NOT lot AND (yon > 0 OR yerinde)),
     sinir AS (
       SELECT malzeme, soy, statu, sum(baska) + LEAST(min(fark), 0) AS baska
         FROM (SELECT k.*, sum(m) OVER w - sum(baska) OVER w AS fark FROM kirmizi k WINDOW w AS (PARTITION BY malzeme, soy, statu ORDER BY id)) k GROUP BY 1, 2, 3),
     t AS (
       SELECT CASE WHEN NOT havuzda THEN malzeme END AS malzeme, soy, CASE WHEN NOT havuzda THEN statu END AS statu, havuzda, COALESCE(sum(yon * miktar) FILTER (WHERE lot AND emir = ANY($3::int[])), 0) AS lot,
              CASE WHEN $4::text[] IS NOT NULL THEN COALESCE(sum(miktar) FILTER (WHERE bu_ret AND yon > 0), 0) END AS bu_ret,
              COALESCE(sum(yon * miktar) FILTER (WHERE NOT lot AND (yon > 0 OR yerinde)), 0) + CASE WHEN havuzda THEN (SELECT baska FROM u) ELSE 0 END AS baska
         FROM h GROUP BY 1, 2, 3, 4),
     satir AS (
       SELECT b.id, b.ilk_giris, COALESCE(p.uretim_emri_id = ($3::int[])[1], false) AS kendi, b.malzeme_id, b.parti_id, b.statu_id, ${HAVUZDA('b.malzeme_id', 'b.statu_id')} AS havuzda, COALESCE(s.soy, b.parti_id) AS soy,
              CASE WHEN p.uretim_emri_id IS NULL THEN COALESCE(a.m, 0) + COALESCE((SELECT sum(k.miktar) FROM kararin k WHERE k.malzeme = b.malzeme_id AND k.parti IS NOT DISTINCT FROM b.parti_id AND k.statu IS NOT DISTINCT FROM b.statu_id), 0) ELSE b.miktar END AS emrin,
              b.miktar - COALESCE((SELECT sum(y.miktar) FROM stok_teslim y WHERE y.durum = 'yolda' AND y.kaynak_konum_id = b.konum_id AND y.malzeme_id = b.malzeme_id
                                                    AND y.parti_id IS NOT DISTINCT FROM b.parti_id AND y.statu_id IS NOT DISTINCT FROM b.statu_id AND y.kalite_durumu = 'red'), 0) AS duran,
              COALESCE((SELECT sum(h.yon * h.miktar) FROM h WHERE h.malzeme = b.malzeme_id AND h.parti IS NOT DISTINCT FROM b.parti_id AND h.statu IS NOT DISTINCT FROM b.statu_id
                                                              AND NOT h.lot AND (h.yon > 0 OR h.yerinde)), 0) AS baska
         FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN soylar s ON s.parti = b.parti_id
         LEFT JOIN akis a ON a.malzeme = b.malzeme_id AND a.parti IS NOT DISTINCT FROM b.parti_id AND a.statu IS NOT DISTINCT FROM b.statu_id
        WHERE b.konum_id = $2 AND b.malzeme_id = ANY($1::int[]) AND b.kalite_durumu = 'red' AND b.miktar > 0),
     x AS (
       SELECT s.*, t.baska AS soy_baska, CASE WHEN NOT s.havuzda THEN (SELECT r.baska FROM sinir r WHERE r.malzeme = s.malzeme_id AND r.soy IS NOT DISTINCT FROM s.soy AND r.statu IS NOT DISTINCT FROM s.statu_id) END AS baska_siniri, LEAST(t.lot, t.bu_ret, sum(s.emrin) OVER w) AS reddin, sum(GREATEST(s.duran, 0)) OVER w AS soy_duran
         FROM satir s JOIN t ON t.havuzda = s.havuzda AND t.soy IS NOT DISTINCT FROM s.soy AND (s.havuzda OR (t.malzeme = s.malzeme_id AND t.statu IS NOT DISTINCT FROM s.statu_id))
       WINDOW w AS (PARTITION BY s.havuzda, s.soy, CASE WHEN NOT s.havuzda THEN s.malzeme_id END, CASE WHEN NOT s.havuzda THEN s.statu_id END))
     SELECT x.malzeme_id AS "malzemeId", x.parti_id AS "partiId", x.statu_id AS "statuId", x.reddin::text AS reddin, x.soy_duran::text AS duran, x.soy_baska::text AS baska, x.baska_siniri::text AS "baskaSiniri",
            x.duran::text AS "satirDurani", x.baska::text AS "satirBaskasi",
            ARRAY(SELECT s.parti::int FROM soylar s WHERE s.soy = x.soy UNION SELECT x.parti_id::int WHERE x.parti_id IS NOT NULL ORDER BY 1) AS "soyPartileri",
            CASE WHEN x.havuzda THEN COALESCE((SELECT json_agg(json_build_object('partiId', p.id, 'statuId', y.statu)) FROM stok_parti p
                                        JOIN unnest($5::int[], $6::int[]) AS y(malzeme, statu) ON y.malzeme = p.malzeme_id
                                                 WHERE p.id = x.parti_id OR p.id IN (SELECT s.parti FROM soylar s WHERE s.soy = x.soy)), '[]') END AS "havuzYerleri"
       FROM x WHERE x.reddin > 0 AND x.duran > 0 ORDER BY x.kendi DESC, x.statu_id IS NULL, x.ilk_giris, x.id`, [malzemeIdler, konumId, emirler, redler, havuz.map((y) => y.malzemeId), havuz.map((y) => y.statuId)]);
// Bu işlemde konuma gelen ya da konumda hâl değiştiren parçanın hâl hâl neti; ayrılan parça kararla dönünce, reddi kalkınca ve uygunsuzluğuna katılınca buradan okunur.
export const islemdeGelenler = (db: Db, konumId: number): Promise<{ malzemeId: number; statuId: number | null; partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }[]> => db.sorgu(
  `SELECT h.malzeme_id AS "malzemeId", y.statu AS "statuId", y.parti AS "partiId", y.kalite AS "kaliteDurumu", sum(y.m)::text AS miktar
     FROM stok_hareketi h JOIN stok_hareket_fisi_satiri s ON s.hareket_id = h.id JOIN stok_hareket_fisi f ON f.id = s.fis_id
     CROSS JOIN LATERAL (VALUES (h.kaynak_konum_id, h.kaynak_statu_id, h.parti_id, h.kaynak_kalite_durumu, -h.miktar),
                                (h.hedef_konum_id, h.hedef_statu_id, COALESCE(h.hedef_parti_id, h.parti_id), h.hedef_kalite_durumu, h.miktar)) AS y(konum, statu, parti, kalite, m)
    WHERE f.islem_kimligi = pg_current_xact_id() AND y.konum = $1 GROUP BY 1, 2, 3, 4 HAVING sum(y.m) > 0`, [konumId]);
