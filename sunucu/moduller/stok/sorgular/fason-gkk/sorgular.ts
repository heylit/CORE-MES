import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { EKSI_KAPANDI } from '../../kurallar.ts';
import { FASON_GKK_ACIKLAMASI } from '../../red-paylari-kurallar.ts';

// 3809: fason dönüşünün GKK'sı. Dönüş karantinaya "karar bekliyor" girer; hareketler dönüşün açıklamasını taşır ("Fason dönüşü · emir X · OP n",
// dis-akis.ts fasonIsindenDonus). Bakiye anahtarı (kart, konum, parti, statü) başına net giren: bu açıklamalı hareketlerin karantinaya
// karar bekliyor gireni eksi aynı anahtardan karar bekliyor çıkanı (dönüşte yarı parça ürüne çevrilir). Kalite Merkezi'nin kararı
// fason adımının iş emri kimliğini ve FASON_GKK_ACIKLAMASI önekini taşır; bekleyen = net giren - karar, karantinadaki bakiyeyle sınırlı.
const FASON_DONUSU = 'Fason dönüşü';
export const FASON_DONUSU_ONEKI = `${FASON_DONUSU} · emir `;
export { FASON_GKK_ACIKLAMASI };
// 4825: fason dönüşünden gelip uygunsuzluğu "kullan" diye kapanan parça karantinadan bu ekle, emriyle ve serbest olarak çıkar.
export const fasonNcrEki = (opNo: number): string => ` · fason dönüşünden · OP ${String(opNo)}`;
export const FASON_NCR_KALIBI = ' · fason dönüşünden · OP ([0-9]+)$';

export interface FasonGkkAnahtari {
  uretimEmriId: number; opNo: number; malzemeId: number; konumId: number; partiId: number | null; statuId: number | null;
  giren: string; kararlanan: string; kabullenen: string; bakiye: string; sonZaman: string; malKabulNo: string | null; irsaliyeNo: string | null;
}

const ANAHTARLAR = `
  WITH donus AS (
    SELECT h.*, substring(h.aciklama from ' · OP ([0-9]+)')::int AS op_no, h.aciklama NOT LIKE '%${EKSI_KAPANDI}%' AS donus
      FROM stok_hareketi h
     WHERE h.uretim_emri_id IS NOT NULL AND h.aciklama LIKE '${FASON_DONUSU_ONEKI}%'
       AND ($1::int IS NULL OR h.uretim_emri_id = $1) AND ($2::int IS NULL OR h.aciklama ~ (' · OP ' || $2::text || '( · |$)'))
  ), giren AS (
    SELECT d.uretim_emri_id, d.op_no, d.malzeme_id, d.hedef_konum_id AS konum_id, COALESCE(d.hedef_parti_id, d.parti_id) AS parti_id, d.hedef_statu_id AS statu_id, d.miktar, d.zaman, d.donus
      FROM donus d JOIN stok_konum k ON k.id = d.hedef_konum_id
     WHERE k.tur = 'karantina' AND d.hedef_kalite_durumu = 'karar_bekliyor'
    UNION ALL
    SELECT d.uretim_emri_id, d.op_no, d.malzeme_id, d.kaynak_konum_id, d.parti_id, d.kaynak_statu_id, -d.miktar, d.zaman, d.donus
      FROM donus d JOIN stok_konum k ON k.id = d.kaynak_konum_id
     WHERE k.tur = 'karantina' AND d.kaynak_kalite_durumu = 'karar_bekliyor'
  ), anahtar AS (
    SELECT uretim_emri_id, op_no, malzeme_id, konum_id, parti_id, statu_id, sum(miktar) AS giren,
           max(max(zaman) FILTER (WHERE donus)) OVER (PARTITION BY uretim_emri_id, op_no, malzeme_id) AS son_zaman
      FROM giren WHERE op_no IS NOT NULL GROUP BY 1, 2, 3, 4, 5, 6
  )
  SELECT a.uretim_emri_id AS "uretimEmriId", a.op_no AS "opNo", a.malzeme_id AS "malzemeId", a.konum_id AS "konumId", a.parti_id AS "partiId",
         a.statu_id AS "statuId", a.giren::text AS giren,
         COALESCE((SELECT sum(k.miktar) FROM stok_hareketi k
                    WHERE k.uretim_emri_id = a.uretim_emri_id AND k.aciklama LIKE '${FASON_GKK_ACIKLAMASI}%' AND k.aciklama ~ (' · OP ' || a.op_no::text || '( · |$)')
                      AND k.malzeme_id = a.malzeme_id AND k.kaynak_konum_id = a.konum_id AND k.parti_id IS NOT DISTINCT FROM a.parti_id
                      AND k.kaynak_statu_id IS NOT DISTINCT FROM a.statu_id AND k.kaynak_kalite_durumu = 'karar_bekliyor'), 0)::text AS kararlanan,
         COALESCE((SELECT sum(k.miktar) FROM stok_hareketi k
                    WHERE k.uretim_emri_id = a.uretim_emri_id AND k.aciklama LIKE '${FASON_GKK_ACIKLAMASI}%' AND k.aciklama ~ (' · OP ' || a.op_no::text || '( · |$)')
                      AND k.malzeme_id = a.malzeme_id AND k.kaynak_konum_id = a.konum_id AND k.parti_id IS NOT DISTINCT FROM a.parti_id
                      AND k.kaynak_statu_id IS NOT DISTINCT FROM a.statu_id AND k.kaynak_kalite_durumu = 'karar_bekliyor'
                      AND k.hedef_kalite_durumu IN ('serbest', 'sartli')), 0)::text AS kabullenen,
         COALESCE((SELECT sum(b.miktar) FROM stok_bakiye b
                    WHERE b.malzeme_id = a.malzeme_id AND b.konum_id = a.konum_id AND b.parti_id IS NOT DISTINCT FROM a.parti_id
                      AND b.statu_id IS NOT DISTINCT FROM a.statu_id AND b.kalite_durumu = 'karar_bekliyor'), 0)::text AS bakiye,
         ${zamanMetni('a.son_zaman')} AS "sonZaman",
         mk.no AS "malKabulNo", mk.irsaliye_no AS "irsaliyeNo"
    FROM anahtar a
    LEFT JOIN LATERAL (SELECT m.no, m.irsaliye_no FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id
           JOIN stok_hareketi sh ON sh.id = s.hareket_id
          WHERE sh.uretim_emri_id = a.uretim_emri_id AND sh.aciklama ~ (' · OP ' || a.op_no::text || '( · |$)') AND sh.aciklama LIKE '${FASON_DONUSU_ONEKI}%'
          ORDER BY m.zaman DESC, s.id DESC LIMIT 1) mk ON true
   WHERE a.giren > 0
   ORDER BY a.son_zaman, a.uretim_emri_id, a.op_no, a.malzeme_id, a.konum_id`;

// Emir ve op verilmezse bütün fason dönüşleri; listede yalnız bekleyeni kalanlar okunur (servis süzer).
export const fasonGkkAnahtarlari = (db: Db, uretimEmriId: number | null = null, opNo: number | null = null): Promise<FasonGkkAnahtari[]> =>
  db.sorgu(ANAHTARLAR, [uretimEmriId, opNo]);

// 4748 D1b: birimin karantinadaki ya da kabuldeki bir lotsuz satırında duran fason dönüşleri, eski dönüş önce: giren, eksi lotuna kavuşan ve
// karar verilen. bag: parçayı lotuna kavuşturan hareketin taşıyacağı açıklama; karantinada dönüşün, kabulde GKK kararının öneki (giriş kontrolü
// bekleyeni, sonraki adım dönen parçayı bu önekten bulur).
export interface FasonDonusBagi { uretimEmriId: number; bag: string; miktar: string }
export const birimFasonDonusBaglari = (
  db: Db, a: { birim: readonly number[]; malzemeId: number; konumId: number; statuId: number; kaliteDurumu: string; konumTuru: string },
): Promise<FasonDonusBagi[]> => db.sorgu(
  `WITH h AS (
     SELECT h.id, h.uretim_emri_id, split_part(h.aciklama, ' · ', 2) || ' · OP ' || substring(h.aciklama from ' · OP ([0-9]+)') AS adim,
            CASE WHEN h.hedef_konum_id = $3 AND h.hedef_statu_id = $4 AND h.hedef_kalite_durumu = $5 THEN h.miktar ELSE 0 END
          - CASE WHEN h.kaynak_konum_id = $3 AND h.kaynak_statu_id = $4 AND h.kaynak_kalite_durumu = $5 THEN h.miktar ELSE 0 END AS net
       FROM stok_hareketi h
      WHERE h.uretim_emri_id = ANY($1::int[]) AND h.malzeme_id = $2 AND h.parti_id IS NULL AND h.hedef_parti_id IS NULL
        AND (h.aciklama LIKE '${FASON_DONUSU_ONEKI}%' OR h.aciklama LIKE '${FASON_GKK_ACIKLAMASI} · %'))
   SELECT uretim_emri_id AS "uretimEmriId", $6::text || ' · ' || adim AS bag, sum(net)::text AS miktar FROM h
    WHERE adim IS NOT NULL GROUP BY uretim_emri_id, adim HAVING sum(net) > 0 ORDER BY min(id) FILTER (WHERE net > 0)`,
  [[...a.birim], a.malzemeId, a.konumId, a.statuId, a.kaliteDurumu, a.konumTuru === 'karantina' ? FASON_DONUSU : FASON_GKK_ACIKLAMASI]);

// 4477: tek fason adımının GKK kararları (emir ve OP), eskiden yeniye; emir sayfasının karar özeti içindir.
export const fasonGkkAdimKararlari = (db: Db, uretimEmriId: number, opNo: number): Promise<{ hedef: string; miktar: string; kisiId: number; zaman: string }[]> => db.sorgu(
  `SELECT k.hedef_kalite_durumu AS hedef, k.miktar::text AS miktar, k.kisi_id AS "kisiId", ${zamanMetni('k.zaman')} AS zaman
     FROM stok_hareketi k
    WHERE k.aciklama LIKE '${FASON_GKK_ACIKLAMASI}%' AND k.kaynak_kalite_durumu = 'karar_bekliyor' AND k.uretim_emri_id = $1
      AND substring(k.aciklama from ' · OP ([0-9]+)')::int = $2
    ORDER BY k.zaman, k.id`,
  [uretimEmriId, opNo],
);

// 4825: adımın dönüşlerinde karantinaya red giren net miktar (statüye çevrilen red iki kez sayılmaz), yarı parçanın biriminde.
export const fasonRedDonen = async (db: Db, uretimEmriId: number, opNo: number): Promise<string> => (await db.tek<{ m: string }>(
  `SELECT COALESCE(sum(CASE WHEN hk.tur = 'karantina' AND h.hedef_kalite_durumu = 'red' THEN h.miktar ELSE 0 END
                     - CASE WHEN kk.tur = 'karantina' AND h.kaynak_kalite_durumu = 'red' THEN h.miktar ELSE 0 END), 0)::text AS m
     FROM stok_hareketi h LEFT JOIN stok_konum hk ON hk.id = h.hedef_konum_id LEFT JOIN stok_konum kk ON kk.id = h.kaynak_konum_id
    WHERE h.uretim_emri_id = $1 AND h.aciklama LIKE '${FASON_DONUSU_ONEKI}%' AND h.aciklama ~ (' · OP ' || $2::text || '( · |$)')`,
  [uretimEmriId, opNo]))?.m ?? '0';

// 4825: adımın dönüşünden uygunsuzluk kapanışıyla serbest kalan miktar (dönen kartın biriminde).
export const fasonNcrSerbesti = async (db: Db, uretimEmriId: number, opNo: number): Promise<string> => (await db.tek<{ m: string }>(
  `SELECT COALESCE(sum(h.miktar), 0)::text AS m FROM stok_hareketi h
    WHERE h.uretim_emri_id = $1 AND substring(h.aciklama from '${FASON_NCR_KALIBI}')::int = $2 AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`,
  [uretimEmriId, opNo]))?.m ?? '0';

// 4825: karantinadaki bir satırda (kart, konum, parti, statü) hangi fason adımının dönüşünden ne kadar durduğu: dönüşle giren, eksi GKK'nın
// kabule ve uygunsuzluk kapanışının serbest bıraktığı. gkkRed: GKK'nın red dediği (giriş kontrolü yapılmış) bölüm; redDuran: dönüşte ya da
// GKK'da red olup duran.
export const karantinadakiFasonDonusleri = (
  db: Db, a: { malzemeId: number; konumId: number; partiId: number; statuId: number | null },
): Promise<{ uretimEmriId: number; opNo: number; miktar: string; gkkRed: string; redDuran: string }[]> => db.sorgu(
  `WITH h AS (
     SELECT h.uretim_emri_id, h.aciklama, h.hedef_kalite_durumu AS hedef_kalite, h.kaynak_kalite_durumu AS kaynak_kalite,
            COALESCE(substring(h.aciklama from '${FASON_NCR_KALIBI}'), substring(h.aciklama from ' · OP ([0-9]+)'))::int AS op_no,
            CASE WHEN h.hedef_konum_id = $2 AND COALESCE(h.hedef_parti_id, h.parti_id) = $3 AND h.hedef_statu_id IS NOT DISTINCT FROM $4 THEN h.miktar ELSE 0 END AS giren,
            CASE WHEN h.kaynak_konum_id = $2 AND h.parti_id = $3 AND h.kaynak_statu_id IS NOT DISTINCT FROM $4 THEN h.miktar ELSE 0 END AS cikan
       FROM stok_hareketi h
      WHERE h.malzeme_id = $1 AND (h.parti_id = $3 OR h.hedef_parti_id = $3) AND (h.hedef_konum_id = $2 OR h.kaynak_konum_id = $2) AND h.uretim_emri_id IS NOT NULL
        AND (h.aciklama LIKE '${FASON_DONUSU_ONEKI}%' OR h.aciklama LIKE '${FASON_GKK_ACIKLAMASI}%' OR h.aciklama ~ '${FASON_NCR_KALIBI}')
   )
   SELECT uretim_emri_id AS "uretimEmriId", op_no AS "opNo", sum(giren - cikan)::text AS miktar,
          COALESCE(sum(cikan) FILTER (WHERE aciklama LIKE '${FASON_GKK_ACIKLAMASI}%' AND hedef_kalite = 'red'), 0)::text AS "gkkRed",
          GREATEST(COALESCE(sum(giren) FILTER (WHERE hedef_kalite = 'red'), 0) - COALESCE(sum(cikan) FILTER (WHERE kaynak_kalite = 'red'), 0), 0)::text AS "redDuran"
     FROM h WHERE op_no IS NOT NULL GROUP BY 1, 2 HAVING sum(giren - cikan) > 0 ORDER BY 1, 2`, [a.malzemeId, a.konumId, a.partiId, a.statuId]);

// 4825: partilerin karantinaya döndüğü fason adımları (emir ve OP); uygunsuzluk açılınca ya da kapanınca adımın hesabı yeniden okunur.
export const partilerinFasonDonusleri = (db: Db, partiIdler: readonly number[]): Promise<{ uretimEmriId: number; opNo: number }[]> => db.sorgu(
  `SELECT DISTINCT h.uretim_emri_id AS "uretimEmriId", substring(h.aciklama from ' · OP ([0-9]+)')::int AS "opNo"
     FROM stok_hareketi h JOIN stok_konum k ON k.id = h.hedef_konum_id
    WHERE COALESCE(h.hedef_parti_id, h.parti_id) = ANY($1::bigint[]) AND h.uretim_emri_id IS NOT NULL AND h.aciklama LIKE '${FASON_DONUSU_ONEKI}%' AND k.tur = 'karantina'
      AND h.aciklama ~ ' · OP [0-9]+' ORDER BY 1, 2`, [[...new Set(partiIdler)]]);

// Fason dönüşü GKK'sı yapılan (en az bir kararı olan) emir ve op çiftleri, zaman aralığında; Yapılan sekmesi içindir.
export const fasonGkkKararlari = (db: Db, a: { baslangic: string; bitis: string; sinir: number }): Promise<{
  hareketId: number; uretimEmriId: number; opNo: number; hedef: string; miktar: string; kisiId: number; zaman: string;
}[]> => db.sorgu(
  `SELECT k.id::int AS "hareketId", k.uretim_emri_id AS "uretimEmriId", substring(k.aciklama from ' · OP ([0-9]+)')::int AS "opNo", k.hedef_kalite_durumu AS hedef, k.miktar::text AS miktar,
          k.kisi_id AS "kisiId", ${zamanMetni('k.zaman')} AS zaman
     FROM stok_hareketi k
    WHERE k.aciklama LIKE '${FASON_GKK_ACIKLAMASI}%' AND k.kaynak_kalite_durumu = 'karar_bekliyor' AND k.uretim_emri_id IS NOT NULL
      AND k.zaman::date BETWEEN $1::date AND $2::date
    ORDER BY k.zaman DESC, k.id DESC LIMIT $3`,
  [a.baslangic, a.bitis, a.sinir],
);
