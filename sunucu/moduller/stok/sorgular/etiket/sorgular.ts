import { NUMARA_ZINCIRI, REDDI_BOZULDU } from '../uretim-lotu/sorgular.ts';
import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { KARAR_OPU } from '../uretim/sorgular.ts';
import { AYRILAN_DONDU, AYRILAN_HATALI } from '../../olcum-ayirmasi-kurallar.ts';

// Etiket Merkezi'nin bekleyen etiket listesi (2223-1 a) bu iki okumadan türetilir; stok kendi kaydetme akışında etiketi bilmez.
// Liste kısa bir zaman aralığına bakar ve en çok EN_COK satır döner: eski kayıt bekleyen sayılmaz.
const EN_COK = 500;

// etiketSayisi: kabulün bütün lotlarından çıkan malzeme etiketi; lotun dolu bakiye satırı başına bir, dolu satırı yoksa lota bir (malzemeEtiketleri).
export interface EtiketMalKabulu { malKabulId: number; no: string; irsaliyeNo: string | null; zaman: string; partiIdler: number[]; etiketSayisi: number }

// Lotu olan satırlar; düzeltme kabulü de kendi lotlarını açtığı için listeye girer.
export const etiketMalKabulleri = (db: Db, baslangic: string): Promise<EtiketMalKabulu[]> => db.sorgu(
  `SELECT mk.id AS "malKabulId", mk.no, mk.irsaliye_no AS "irsaliyeNo", ${zamanMetni('mk.zaman')} AS zaman,
          array_agg(s.parti_id::int ORDER BY s.sira) AS "partiIdler",
          (SELECT sum(greatest(1, (SELECT count(*) FROM stok_bakiye b WHERE b.parti_id = l.id AND b.miktar > 0)))::int
             FROM unnest(array_agg(DISTINCT s.parti_id)) AS l(id)) AS "etiketSayisi"
     FROM stok_mal_kabul mk JOIN stok_mal_kabul_satiri s ON s.mal_kabul_id = mk.id
    WHERE mk.zaman >= $1::timestamptz AND s.parti_id IS NOT NULL
    GROUP BY mk.id ORDER BY mk.zaman DESC, mk.id DESC LIMIT ${String(EN_COK)}`, [baslangic]);

// Hatalı kararı ret olan ve o günden beri kırmızısından parça bırakılmamış lot.
const REDDI_DURUYOR = `r.kalite_karari = 'red' AND NOT ${REDDI_BOZULDU}`;
export interface EtiketKaliteDegisimi {
  bakiyeId: number; lotNo: string; malzemeId: number; konumKod: string; miktar: string; kaliteDurumu: KaliteDurumu; degisim: string;
  // Satır, reddi hâlâ duran hatalı kaydın lotundaysa o kayıt: kâğıdı hatalı parça etiketidir.
  reddedilenKayitId: number | null;
}

// Ölçümle ayrılan parça hatalı denince önceki hâline döner ve kaydının adıyla bekler: kâğıdı hatalı parça etiketidir (5642).
const KENDI_KAGIDI_YOK = `NOT (right(coalesce(h.aciklama, ''), ${String(AYRILAN_DONDU.length)}) = '${AYRILAN_DONDU}' OR starts_with(coalesce(h.aciklama, ''), '${AYRILAN_HATALI}'))`;
// Kalite durumunu değiştiren yer içi hareket (karantina, karar, şartlı, red, serbest bırakma) ve onun vardığı dolu bakiye satırı.
// Girişte kabulde basılmaz (897 b): yalnız iki konumlu (kaynaklı) hareket sayılır. Aynı durumda yer değiştirme sayılmaz.
// Aynı yerdeki başka hâl (işlenmemiş malzeme) karardan geçmemiştir, satırı ayrıdır.
// Bir kısmı kararla çıkan kırmızının kalanı da değişmiş sayılır: kâğıdındaki adet eskidi. Parça bırakılmadan önce aynı işlemde (aynı zaman)
// eski yerine taşındıysa kalan, taşımanın kaynağındadır.
export const etiketKaliteDegisimleri = (db: Db, baslangic: string): Promise<EtiketKaliteDegisimi[]> => db.sorgu(
  `WITH h AS (
     SELECT h.* FROM stok_hareketi h
      WHERE h.zaman >= $1::timestamptz AND h.parti_id IS NOT NULL AND h.kaynak_konum_id IS NOT NULL AND h.hedef_konum_id IS NOT NULL
        AND coalesce(h.hedef_kalite_durumu, 'serbest') <> coalesce(h.kaynak_kalite_durumu, 'serbest')
   ), d AS (
     SELECT y.parti_id, y.konum, y.statu, y.kalite, max(y.zaman) AS z
       FROM (SELECT h.parti_id, h.hedef_konum_id AS konum, h.hedef_statu_id AS statu, coalesce(h.hedef_kalite_durumu, 'serbest') AS kalite, h.zaman FROM h WHERE ${KENDI_KAGIDI_YOK}
             UNION ALL SELECT m.parti_id, m.kaynak_konum_id, m.kaynak_statu_id, 'red', m.zaman FROM h
               JOIN stok_hareketi m ON m.parti_id = h.parti_id AND m.zaman = h.zaman AND m.kaynak_kalite_durumu = 'red' AND m.kaynak_konum_id IS NOT NULL
              WHERE h.kaynak_kalite_durumu = 'red') y
      GROUP BY 1, 2, 3, 4
   )
   SELECT b.id::int AS "bakiyeId", p.lot_no AS "lotNo", b.malzeme_id AS "malzemeId", k.kod AS "konumKod", b.miktar::text AS miktar,
          b.kalite_durumu AS "kaliteDurumu", ${zamanMetni('d.z')} AS degisim,
          (SELECT r.hatali_kaydi_id::int FROM stok_refakat_partisi r WHERE r.id = p.refakat_partisi_id AND b.kalite_durumu = 'red' AND ${REDDI_DURUYOR}) AS "reddedilenKayitId"
     FROM d JOIN stok_bakiye b ON b.parti_id = d.parti_id AND b.konum_id = d.konum AND b.statu_id IS NOT DISTINCT FROM d.statu AND b.kalite_durumu = d.kalite
     JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.miktar > 0
    ORDER BY d.z DESC, b.id DESC LIMIT ${String(EN_COK)}`, [baslangic]);
// Hatalı kaydı reddedilmiş ama kırmızısından parça bırakılmış olanlar: etiketindeki karar ve adet eskidir, satırların kalite etiketi basılır.
export const reddiBozulanKayitlar = async (db: Db, kayitIdler: readonly number[]): Promise<Set<number>> =>
  new Set((kayitIdler.length === 0 ? [] : await db.sorgu<{ id: number }>(
    `SELECT r.hatali_kaydi_id::int AS id FROM stok_refakat_partisi r WHERE r.hatali_kaydi_id = ANY($1::int[]) AND r.kalite_karari = 'red' AND ${REDDI_BOZULDU}`, [[...kayitIdler]])).map((x) => x.id));

// 5678: bu işlemin (kararın) kalitesini değiştirdiği dolu satırlar ve bir kısmı karardan geçen satırda karar bekleyen ya da kırmızı kalan:
// kâğıdındaki adet eskidi. Hatalı denen parça karar beklerken ayrılır, bırakılan kırmızı önce eski yerine taşınır: bu hareketlerde kalite
// değişmez, kalan yine sayılır. Hareketi işlemine fişi bağlar.
export const islemdeKalitesiDegisenler = (db: Db): Promise<Omit<EtiketKaliteDegisimi, 'degisim' | 'malzemeId'>[]> => db.sorgu(
  `WITH h AS (
     SELECT h.* FROM stok_hareket_fisi f JOIN stok_hareket_fisi_satiri s ON s.fis_id = f.id JOIN stok_hareketi h ON h.id = s.hareket_id
      WHERE f.islem_kimligi = pg_current_xact_id() AND h.kaynak_konum_id IS NOT NULL AND h.hedef_konum_id IS NOT NULL
        AND (coalesce(h.hedef_kalite_durumu, 'serbest') <> coalesce(h.kaynak_kalite_durumu, 'serbest') OR h.kaynak_kalite_durumu IN ('karar_bekliyor', 'red'))),
   y AS (
     SELECT coalesce(h.hedef_parti_id, h.parti_id) AS parti, h.hedef_konum_id AS konum, h.hedef_statu_id AS statu, coalesce(h.hedef_kalite_durumu, 'serbest') AS kalite, 0 AS sira FROM h
      WHERE coalesce(h.hedef_kalite_durumu, 'serbest') <> coalesce(h.kaynak_kalite_durumu, 'serbest') AND ${KENDI_KAGIDI_YOK}
     UNION ALL SELECT h.parti_id, h.kaynak_konum_id, h.kaynak_statu_id, h.kaynak_kalite_durumu, 1 FROM h WHERE h.kaynak_kalite_durumu IN ('karar_bekliyor', 'red'))
   SELECT b.id::int AS "bakiyeId", p.lot_no AS "lotNo", k.kod AS "konumKod", b.miktar::text AS miktar, b.kalite_durumu AS "kaliteDurumu",
          (SELECT r.hatali_kaydi_id::int FROM stok_refakat_partisi r WHERE r.id = p.refakat_partisi_id AND b.kalite_durumu = 'red' AND ${REDDI_DURUYOR}) AS "reddedilenKayitId"
     FROM (SELECT parti, konum, statu, kalite, min(sira) AS sira FROM y GROUP BY 1, 2, 3, 4) y
     JOIN stok_bakiye b ON b.parti_id = y.parti AND b.konum_id = y.konum AND b.statu_id IS NOT DISTINCT FROM y.statu AND b.kalite_durumu = y.kalite
     JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.miktar > 0 ORDER BY y.sira, b.id LIMIT ${String(EN_COK)}`);

// 5678: kararın vardığı satır, parça aynı yerde ve aynı durumda duruyorsa; taşınan, karışan ya da kararı değişen parça gelmez.
export const kararHareketlerininSatirlari = (db: Db, hareketIdler: readonly number[]): Promise<{ hareketId: number; bakiyeId: number; lotNo: string; konumKod: string; reddedilenKayitId: number | null }[]> =>
  hareketIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT h.id::int AS "hareketId", b.id::int AS "bakiyeId", p.lot_no AS "lotNo", k.kod AS "konumKod",
            (SELECT r.hatali_kaydi_id::int FROM stok_refakat_partisi r WHERE r.id = p.refakat_partisi_id AND ${REDDI_DURUYOR}) AS "reddedilenKayitId"
       FROM stok_hareketi h
       JOIN stok_bakiye b ON b.parti_id = coalesce(h.hedef_parti_id, h.parti_id) AND b.konum_id = h.hedef_konum_id AND b.statu_id IS NOT DISTINCT FROM h.hedef_statu_id
         AND b.kalite_durumu = coalesce(h.hedef_kalite_durumu, 'serbest')
       JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id
      WHERE h.id = ANY($1::bigint[]) AND b.miktar > 0`, [[...hareketIdler]]);

export interface EtiketRefakatVerilisi {
  // 4620 D2b: üretim lotunun numarası (eski kartta null); lotsuz hammaddeden doğan lotun kaynak lotu boştur.
  refakatPartisiId: number; uretimEmriId: number; sira: number; lotNo: string | null; uretimLotNo: string | null; malzemeId: number; verilis: string;
  // 4706: lotun verilişten sonraki geçerli teslimleri; birinin etiketi lotun kâğıdı yerine geçer.
  sonrakiTeslimler: number[];
}

// Depodan emre lot verilişi (2223-2 a): depo lotu emre ayırınca refakat partisi doğar ve kartı basılır. Lotsuz açılan kart lota
// bağlanınca basılabilir olur; olay zamanı bağlanma anıdır. Üretim lotu (4620) lotsuz kaynakla da doğduğu an basılır. İptal ve başka karta birleşen kart sayılmaz.
// 4694: lottan parça ayrılınca (bölme, hatalı) ya da ayrılan hatalı geri dönünce (kabul, iptal; numarası değişen lotta eski numaranın
// hatalısı da) kâğıttaki adet eskir; olay zamanı o ana kayar, kart yeniden basılacaklara düşer.
export const etiketRefakatVerilisleri = (db: Db, baslangic: string): Promise<EtiketRefakatVerilisi[]> => db.sorgu(
  `WITH RECURSIVE ${NUMARA_ZINCIRI(`SELECT r.id, r.id, 0 FROM stok_refakat_partisi r WHERE r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL
          AND EXISTS (SELECT 1 FROM stok_uretim_lotu_soyu b WHERE b.alt_refakat_partisi_id = r.id AND b.tur = 'birlesme')`)}
   SELECT r.id AS "refakatPartisiId", r.uretim_emri_id AS "uretimEmriId", r.sira, p.lot_no AS "lotNo", r.lot_no AS "uretimLotNo", r.malzeme_id AS "malzemeId",
          ${zamanMetni('o.zaman')} AS verilis,
          ARRAY(SELECT t.id::int FROM stok_teslim t JOIN stok_parti tp ON tp.id = t.parti_id
                 WHERE r.lot_no IS NOT NULL AND tp.refakat_partisi_id = r.id AND t.gonderim >= o.zaman AND t.durum IN ('yolda', 'teslim') ORDER BY t.id) AS "sonrakiTeslimler"
     FROM stok_refakat_partisi r LEFT JOIN stok_parti p ON p.id = r.parti_id
     CROSS JOIN LATERAL (
       SELECT greatest(coalesce(r.lota_baglanma_zamani, r.kayit_zamani), max(s.zaman),
                max(CASE WHEN c.kalite_karari IN ('kabul', 'sartli_kabul') THEN c.kalite_karari_zamani END), max(c.iptal_zamani) FILTER (WHERE s.tur = 'karantina')) AS zaman
         FROM stok_uretim_lotu_soyu s JOIN stok_refakat_partisi c ON c.id = s.alt_refakat_partisi_id
        WHERE s.ust_refakat_partisi_id IN (SELECT r.id UNION SELECT z.ata FROM z WHERE z.id = r.id) AND s.tur IN ('bolme', 'karantina')) o
    WHERE r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL AND (p.id IS NOT NULL OR r.lot_no IS NOT NULL)
      AND o.zaman >= $1::timestamptz
    ORDER BY o.zaman DESC, r.id DESC LIMIT ${String(EN_COK)}`, [baslangic]);

// 5346: lotların yoldaki teslimi (lot başına ilk).
export const kartlarinYoldakileri = async (db: Db, lotIdler: readonly number[]): Promise<Map<number, number>> =>
  new Map((lotIdler.length === 0 ? [] : await db.sorgu<{ lotId: number; teslimId: number }>(
    `SELECT p.refakat_partisi_id::int AS "lotId", min(t.id)::int AS "teslimId" FROM stok_teslim t JOIN stok_parti p ON p.id = t.parti_id
      WHERE p.refakat_partisi_id = ANY($1::int[]) AND t.durum = 'yolda' GROUP BY 1`, [[...lotIdler]])).map((x) => [x.lotId, x.teslimId]));
// 5346: lottan ayrılan hatalıların kayıtları. Hatalı, ayrıldığı lota yazılır; o lot numarası değişerek ya da elle birleşerek kapandıysa
// parçanın girdisi bugünkü lottadır, bu yüzden birleşerek gelen bütün üst lotlar da okunur. Kararı ve iptali çağıran kayıttan okur: karar
// lotsuz yazıldıysa hatalı lotu kararsız ve açık kalır, kısmi kararda eski lot kapanır. Kaydına bağlı olmayan eski lotun payı bilinmez, gelmez.
// Payı kendine ayrılan hatalı lotun partisi vardır; tükense de payı üst lotta aranmaz.
const LOTTAN_AYRILAN_HATALILAR = `WITH RECURSIVE z(id, ata) AS (
       SELECT id, id FROM stok_refakat_partisi WHERE id = ANY($1::int[])
       UNION SELECT z.id, s.ust_refakat_partisi_id FROM z JOIN stok_uretim_lotu_soyu s ON s.alt_refakat_partisi_id = z.ata AND s.tur = 'birlesme'),
     hatali AS (
       SELECT DISTINCT z.id::int AS "lotId", c.id, c.hatali_kaydi_id::int AS "hataliKaydiId", c.lot_no AS "hataliLotNo" FROM z
         JOIN stok_uretim_lotu_soyu s ON s.ust_refakat_partisi_id = z.ata AND s.tur = 'karantina'
         JOIN stok_refakat_partisi c ON c.id = s.alt_refakat_partisi_id
        WHERE c.hatali_kaydi_id IS NOT NULL)`;
export const lotlarinHatalilari = (db: Db, lotIdler: readonly number[]): Promise<{ lotId: number; hataliKaydiId: number; hataliLotNo: string }[]> =>
  lotIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `${LOTTAN_AYRILAN_HATALILAR} SELECT DISTINCT h."lotId", h."hataliKaydiId", h."hataliLotNo" FROM hatali h
      WHERE NOT EXISTS (SELECT 1 FROM stok_parti p WHERE p.refakat_partisi_id = h.id) ORDER BY 1, 2`, [[...lotIdler]]);
// 5739: hurda kararının stokta bulamayıp eksiye yazdığı parça; önceki operasyon sayılınca kapanır.
export const kararHurdasininEksileri = (db: Db, emirler: readonly number[]): Promise<{ uretimEmriId: number; malzemeId: number; miktar: string }[]> =>
  emirler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT h.uretim_emri_id AS "uretimEmriId", h.malzeme_id AS "malzemeId", sum(h.miktar)::text AS miktar FROM stok_hareketi h
      WHERE h.uretim_emri_id = ANY($1::int[]) AND h.tur = 'cikis' AND h.onayli_eksi AND h.cikis_nedeni = 'fire' AND h.parti_id IS NULL AND h.kaynak_statu_id IS NOT NULL
        AND h.aciklama LIKE '%' || $2 || '%' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
        AND NOT EXISTS (SELECT 1 FROM stok_refakat_istisna_dusumu i WHERE i.hareket_id = h.id)
      GROUP BY 1, 2`, [[...emirler], KARAR_OPU]);
// Hatalısı kendi payıyla karar bekleyen lotlar: kendi stoğu bittiyse nedeni budur.
export const hatalisiPayiylaDuranLotlar = async (db: Db, lotIdler: readonly number[]): Promise<Set<number>> =>
  new Set((lotIdler.length === 0 ? [] : await db.sorgu<{ id: number }>(
    `${LOTTAN_AYRILAN_HATALILAR} SELECT DISTINCT h."lotId" AS id FROM hatali h
       JOIN stok_parti p ON p.refakat_partisi_id = h.id JOIN stok_bakiye b ON b.parti_id = p.id
      WHERE b.miktar > 0 AND b.kalite_durumu = 'karar_bekliyor'`, [[...lotIdler]])).map((x) => x.id));
export const lotlarinHataliKayitlari = async (db: Db, lotIdler: readonly number[]): Promise<Map<number, number>> =>
  new Map((lotIdler.length === 0 ? [] : await db.sorgu<{ id: number; kayit: number }>(
    'SELECT id, hatali_kaydi_id::int AS kayit FROM stok_refakat_partisi WHERE id = ANY($1::int[]) AND hatali_kaydi_id IS NOT NULL', [[...lotIdler]])).map((x) => [x.id, x.kayit]));
export const partininLotu = async (db: Db, partiId: number): Promise<number | null> =>
  (await db.tek<{ id: number | null }>('SELECT refakat_partisi_id::int AS id FROM stok_parti WHERE id = $1', [partiId]))?.id ?? null;
// 5346: lotların teslimsiz üretim etiketleri (4570), eskiden yeniye.
export interface LotUretimEtiketi { lotId: number; id: number; malzemeId: number; statuId: number | null; cikisOpNo: number; miktar: string }
export const lotlarinUretimEtiketleri = (db: Db, lotIdler: readonly number[]): Promise<LotUretimEtiketi[]> =>
  lotIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT p.refakat_partisi_id::int AS "lotId", e.id, e.malzeme_id AS "malzemeId", e.statu_id AS "statuId", e.cikis_op_no AS "cikisOpNo", e.miktar::text AS miktar
       FROM stok_uretim_etiketi e JOIN stok_parti p ON p.id = e.parti_id WHERE p.refakat_partisi_id = ANY($1::int[]) ORDER BY e.id`, [[...lotIdler]]);
// 5346: lotun, etiketten sonraki defteri: etiketin statüsünden lota giren net miktar (geri alınan hareket ve sayımı geri alınıp
// işlenmemişe dönen parça düşülür; yalnız yer değiştiren sayılmaz) ve lotun işlenmiş parçasındaki net değişim.
export const etikettenSonrasi = async (db: Db, lotId: number, etiketId: number): Promise<{ yeniIslenen: string; islenmisFarki: string }> =>
  (await db.tek<{ yeniIslenen: string; islenmisFarki: string }>(
    `WITH e AS (SELECT zaman, malzeme_id, statu_id FROM stok_uretim_etiketi WHERE id = $2),
          p AS (SELECT id FROM stok_parti WHERE refakat_partisi_id = $1),
          h AS (SELECT x.id, x.tur, x.miktar, x.geri_alinan_id, x.zaman,
                       x.hedef_konum_id IS NOT NULL AND coalesce(x.hedef_parti_id, x.parti_id) IN (SELECT id FROM p) AS girdi,
                       x.kaynak_konum_id IS NOT NULL AND x.parti_id IN (SELECT id FROM p) AS cikti, x.hedef_statu_id AS hedef, x.kaynak_statu_id AS kaynak
                  FROM stok_hareketi x WHERE x.malzeme_id = (SELECT malzeme_id FROM e) AND (x.parti_id IN (SELECT id FROM p) OR x.hedef_parti_id IN (SELECT id FROM p))),
          y AS (SELECT h.id, h.miktar, h.zaman FROM h, e WHERE h.tur <> 'geri_alma' AND h.girdi AND h.hedef = e.statu_id AND NOT (h.cikti AND h.kaynak IS NOT DISTINCT FROM e.statu_id))
     SELECT (coalesce((SELECT sum(y.miktar) FROM y, e WHERE y.zaman > e.zaman), 0)
             - coalesce((SELECT sum(g.miktar) FROM h g JOIN y ON y.id = g.geri_alinan_id, e WHERE g.zaman > e.zaman), 0)
             - coalesce((SELECT sum(h.miktar) FROM h, e WHERE h.zaman > e.zaman AND h.tur <> 'geri_alma' AND h.cikti AND h.girdi AND h.kaynak = e.statu_id AND h.hedef IS NULL), 0))::text AS "yeniIslenen",
            coalesce((SELECT sum(CASE WHEN h.girdi AND h.hedef IS NOT NULL THEN h.miktar ELSE 0 END - CASE WHEN h.cikti AND h.kaynak IS NOT NULL THEN h.miktar ELSE 0 END)
                        FROM h, e WHERE h.zaman > e.zaman), 0)::text AS "islenmisFarki"`, [lotId, etiketId]))!;

// 4871: Etiket Merkezi'nin tek arama kutusu. Numarası metne uyan ya da verilen emirlere ait, etiketi basılabilen kayıtlar. Kartı lot
// numarası taşıyan üretim lotunun kâğıdı malzeme kartıdır, lot etiketi değil; kartı numarasız partinin kâğıdı kendi lot etiketidir. İptal
// ve birleşmiş kart, iptal teslim gelmez. Tür başına en çok `sinir` satır.
export interface EtiketAdayi {
  tur: 'lot' | 'malzeme-karti' | 'refakat-partisi' | 'teslim' | 'uretim-etiketi' | 'konum' | 'istasyon';
  id: number; no: string | null; ad: string | null; malzemeId: number | null; uretimEmriId: number | null; sira: number | null;
}
const ADAY = (tur: EtiketAdayi['tur'], id: string, no: string, alanlar: { ad?: string; malzeme?: string; emir?: string; sira?: string }, kaynak: string, kosul: string, zaman: string, emirKosulu = ''): string => {
  const uyar = `(public.arama_sade(${no}) LIKE $2${alanlar.ad ? ` OR public.arama_sade(${alanlar.ad}) LIKE $2` : ''}${alanlar.emir ? ` OR (${alanlar.emir} = ANY($4::int[])${emirKosulu})` : ''})`;
  return `(SELECT '${tur}'::text AS tur, ${id}::int AS id, ${no} AS no, ${alanlar.ad ?? 'NULL::text'} AS ad, ${alanlar.malzeme ?? 'NULL::int'} AS "malzemeId", ${alanlar.emir ?? 'NULL::int'} AS "uretimEmriId",
     ${alanlar.sira ?? 'NULL::int'} AS sira, (public.arama_sade(${no}) = $1) AS tam
     FROM ${kaynak} WHERE ${kosul} AND ${uyar} ORDER BY (public.arama_sade(${no}) = $1) DESC NULLS LAST, ${zaman} LIMIT $3)`;
};
const ADAYLAR = [
  ADAY('malzeme-karti', 'r.id', 'r.lot_no', { malzeme: 'r.malzeme_id', emir: 'r.uretim_emri_id', sira: 'r.sira' }, 'stok_refakat_partisi r', "r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL AND r.lot_no IS NOT NULL", 'r.id DESC'),
  ADAY('refakat-partisi', 'r.id', 'p.lot_no', { malzeme: 'r.malzeme_id', emir: 'r.uretim_emri_id', sira: 'r.sira' }, 'stok_refakat_partisi r JOIN stok_parti p ON p.id = r.parti_id', "r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL AND r.lot_no IS NULL", 'r.id DESC'),
  ADAY('teslim', 't.id', 't.no', { malzeme: 't.malzeme_id', emir: 't.uretim_emri_id' }, 'stok_teslim t', "t.durum <> 'iptal'", 't.id DESC', " AND t.durum = 'yolda'"),
  ADAY('uretim-etiketi', 'e.id', 'e.no', { malzeme: 'e.malzeme_id', emir: 'e.uretim_emri_id' }, 'stok_uretim_etiketi e', 'true', 'e.id DESC'),
  ADAY('lot', 'p.id', 'p.lot_no', { malzeme: 'p.malzeme_id' }, 'stok_parti p LEFT JOIN stok_refakat_partisi k ON k.id = p.refakat_partisi_id', 'p.lot_no IS NOT NULL AND k.lot_no IS NULL', 'p.id DESC'),
  ADAY('istasyon', 'k.istasyon_id', 'k.kod', { ad: 'k.ad' }, 'stok_konum k', 'k.aktif AND k.istasyon_id IS NOT NULL', 'k.kod'),
  ADAY('konum', 'k.id', 'k.kod', { ad: 'k.ad' }, 'stok_konum k', 'k.aktif AND k.istasyon_id IS NULL', 'k.kod'),
];
export const etiketAdaylari = (db: Db, a: { sade: string; desen: string; emirIdler: readonly number[]; sinir: number }): Promise<EtiketAdayi[]> =>
  db.sorgu(`SELECT tur, id, no, ad, "malzemeId", "uretimEmriId", sira FROM (${ADAYLAR.join(' UNION ALL ')}) x ORDER BY tam DESC NULLS LAST`, [a.sade, a.desen, a.sinir, [...a.emirIdler]]);
// Üretim lotuna bağlı partinin kartı; bağlı değilse ya da lot yoksa null.
export const partininKarti = async (db: Db, lotNo: string): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT r.id FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE p.lot_no = $1', [lotNo]))?.id ?? null;

// 5353: Etiket Merkezi'nin seçerek basma listeleri. Süzgeç ve sınır burada, `haric` (basılmış kimlikler) çağırandan gelir. Miktar taşımaz.
export interface EtiketListeSuzgeci { desen: string | null; depo: string | null; haric: readonly number[]; sinir: number }
const LISTE_SUZGECI = (id: string): string => `NOT EXISTS (SELECT 1 FROM unnest($3::int[]) AS h(id) WHERE h.id = ${id})`;
// Kişi zimmeti, fason yolu ve bileme sırası gerçek bir yer değildir, asılacak etiketi yoktur; istasyonun yeri kendi türündedir.
const YER_KAYNAGI = `stok_konum k JOIN stok_depo d ON d.id = k.depo_id
    WHERE k.aktif AND k.istasyon_id IS NULL AND k.tur NOT IN ('kisi', 'yolda', 'bileme_bekler', 'bilemede')`;
export interface EtiketYeri { id: number; kod: string; ad: string | null; rafGozu: boolean; depo: string }
export async function etiketYerleri(db: Db, s: EtiketListeSuzgeci): Promise<{ satirlar: EtiketYeri[]; toplam: number; depolar: string[] }> {
  const l = await db.sorgu<EtiketYeri & { toplam: number }>(
    `SELECT k.id, k.kod, k.ad, k.tur = 'raf_gozu' AS "rafGozu", d.ad AS depo, count(*) OVER ()::int AS toplam FROM ${YER_KAYNAGI}
        AND ($1::text IS NULL OR public.arama_sade(k.kod) LIKE $1 OR public.arama_sade(k.ad) LIKE $1) AND ($2::text IS NULL OR d.ad = $2) AND ${LISTE_SUZGECI('k.id')}
      ORDER BY k.kod LIMIT $4`, [s.desen, s.depo, [...s.haric], s.sinir]);
  const depolar = await db.sorgu<{ ad: string }>(`SELECT DISTINCT d.ad FROM ${YER_KAYNAGI} ORDER BY 1`);
  return { satirlar: l.map(({ toplam: _, ...y }) => y), toplam: l[0]?.toplam ?? 0, depolar: depolar.map((d) => d.ad) };
}
export const etiketIstasyonYerleri = (db: Db): Promise<{ istasyonId: number; kod: string }[]> =>
  db.sorgu('SELECT istasyon_id AS "istasyonId", kod FROM stok_konum WHERE aktif AND istasyon_id IS NOT NULL ORDER BY kod');

// Depoda duran lot: dolu bakiyesi olan parti. Üretim lotunun kâğıdı malzeme kartıdır (etiketAdaylari ile aynı ayrım), birleşen lot da
// basılmaz. `etiketSayisi` basımla aynı sayımdır: dolu bakiye satırı başına bir kâğıt.
const LOT_KAYNAGI = `stok_parti p
    JOIN (SELECT b.parti_id, count(*)::int AS etiket, count(DISTINCT b.konum_id)::int AS yer, min(k.kod) AS kod, array_agg(DISTINCT d.ad ORDER BY d.ad) AS depolar
            FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_depo d ON d.id = k.depo_id
           WHERE b.miktar > 0 AND b.parti_id IS NOT NULL GROUP BY b.parti_id) y ON y.parti_id = p.id
    LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
    WHERE r.lot_no IS NULL AND r.birlestigi_refakat_partisi_id IS NULL`;
export interface EtiketLotu { id: number; lotNo: string; malzemeId: number; etiketSayisi: number; yerSayisi: number; konumKod: string; depolar: string[] }
export async function etiketLotlari(db: Db, s: EtiketListeSuzgeci & { malzemeIdler: readonly number[] }): Promise<{ satirlar: EtiketLotu[]; toplam: number; depolar: string[] }> {
  const l = await db.sorgu<EtiketLotu & { toplam: number }>(
    `SELECT p.id::int AS id, p.lot_no AS "lotNo", p.malzeme_id AS "malzemeId", y.etiket AS "etiketSayisi", y.yer AS "yerSayisi", y.kod AS "konumKod", y.depolar,
            count(*) OVER ()::int AS toplam FROM ${LOT_KAYNAGI}
        AND ($1::text IS NULL OR public.arama_sade(p.lot_no) LIKE $1 OR p.malzeme_id = ANY($5::int[])) AND ($2::text IS NULL OR $2 = ANY(y.depolar)) AND ${LISTE_SUZGECI('p.id')}
      ORDER BY p.id DESC LIMIT $4`, [s.desen, s.depo, [...s.haric], s.sinir, [...s.malzemeIdler]]);
  const depolar = await db.sorgu<{ ad: string }>(`SELECT DISTINCT unnest(y.depolar) AS ad FROM ${LOT_KAYNAGI} ORDER BY 1`);
  return { satirlar: l.map(({ toplam: _, ...x }) => x), toplam: l[0]?.toplam ?? 0, depolar: depolar.map((d) => d.ad) };
}
export const etiketLotMalzemeleri = async (db: Db): Promise<number[]> =>
  (await db.sorgu<{ id: number }>('SELECT DISTINCT malzeme_id AS id FROM stok_bakiye WHERE miktar > 0 AND parti_id IS NOT NULL')).map((x) => x.id);

// Açık üretim lotları (iptal ve birleşen yok). Stoğu olmayan ve hatalı parçanın lotu da gelir: kartı basılmaz, nedeni malzemeKartiEngelleri'ndedir.
// Yer, lotun dolu bakiyesinin durduğu istasyon ya da depodur; stoğu olanlar öndedir.
const URETIM_LOTU_KAYNAGI = `stok_refakat_partisi r
    LEFT JOIN (SELECT p.refakat_partisi_id AS id, array_remove(array_agg(DISTINCT k.istasyon_id), NULL) AS istasyonlar,
                      array_remove(array_agg(DISTINCT CASE WHEN k.istasyon_id IS NULL THEN d.ad END), NULL) AS depolar
                 FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id JOIN stok_konum k ON k.id = b.konum_id JOIN stok_depo d ON d.id = k.depo_id
                WHERE b.miktar > 0 AND p.refakat_partisi_id IS NOT NULL GROUP BY 1) y ON y.id = r.id
    WHERE r.lot_no IS NOT NULL AND r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL`;
export const etiketUretimLotuKaynaklari = (db: Db): Promise<{ uretimEmriId: number; malzemeId: number }[]> =>
  db.sorgu(`SELECT DISTINCT uretim_emri_id AS "uretimEmriId", malzeme_id AS "malzemeId" FROM stok_refakat_partisi
             WHERE lot_no IS NOT NULL AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL`);
export interface EtiketUretimLotu { id: number; lotNo: string; malzemeId: number; uretimEmriId: number; istasyonlar: number[]; depolar: string[] }
export interface UretimLotuSuzgeci {
  emirler: readonly number[]; ara: { desen: string; malzemeIdler: readonly number[]; emirIdler: readonly number[] } | null;
  yer: { istasyonIdler: readonly number[]; depo: string } | null; haric: readonly number[]; sinir: number;
}
export async function etiketUretimLotlari(db: Db, s: UretimLotuSuzgeci): Promise<{ satirlar: EtiketUretimLotu[]; toplam: number }> {
  const l = await db.sorgu<EtiketUretimLotu & { toplam: number }>(
    `SELECT r.id, r.lot_no AS "lotNo", r.malzeme_id AS "malzemeId", r.uretim_emri_id AS "uretimEmriId", COALESCE(y.istasyonlar, '{}') AS istasyonlar,
            COALESCE(y.depolar, '{}') AS depolar, count(*) OVER ()::int AS toplam FROM ${URETIM_LOTU_KAYNAGI} AND r.uretim_emri_id = ANY($1::int[])
        AND ($2::text IS NULL OR public.arama_sade(r.lot_no) LIKE $2 OR r.malzeme_id = ANY($5::int[]) OR r.uretim_emri_id = ANY($6::int[]))
        AND ($7::int[] IS NULL OR y.istasyonlar && $7 OR $8 = ANY(y.depolar)) AND ${LISTE_SUZGECI('r.id')}
      ORDER BY y.id IS NULL, r.id DESC LIMIT $4`,
    [[...s.emirler], s.ara?.desen ?? null, [...s.haric], s.sinir, [...s.ara?.malzemeIdler ?? []], [...s.ara?.emirIdler ?? []], s.yer === null ? null : [...s.yer.istasyonIdler], s.yer?.depo ?? null]);
  return { satirlar: l.map(({ toplam: _, ...x }) => x), toplam: l[0]?.toplam ?? 0 };
}
export const etiketUretimLotuYerleri = async (db: Db, emirler: readonly number[]): Promise<{ istasyonlar: number[]; depolar: string[] }> =>
  (await db.tek<{ istasyonlar: number[]; depolar: string[] }>(
    `WITH l AS (SELECT y.istasyonlar, y.depolar FROM ${URETIM_LOTU_KAYNAGI} AND y.id IS NOT NULL AND r.uretim_emri_id = ANY($1::int[]))
     SELECT ARRAY(SELECT DISTINCT unnest(istasyonlar) FROM l) AS istasyonlar, ARRAY(SELECT DISTINCT unnest(depolar) FROM l) AS depolar`, [[...emirler]]))!;
