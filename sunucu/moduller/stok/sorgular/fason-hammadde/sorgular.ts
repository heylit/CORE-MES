import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { FASON_DONUSU_ONEKI } from '../fason-gkk/sorgular.ts';
import { HATALI_PAYI_DEGIL_SQL, KULLANILABILIR_SQL } from '../ortak/sorgular.ts';
import { EMIRLI_AKIS_SQL, FASON_GIDIS_DUZELTMESI, FASON_GONDERIMI, URETIM_SAYIMI } from '../uretim/sorgular.ts';

// 5464: işlerin fason firmasında duran ham maddesi, malzeme ve iş başına. Kaydı bakiyeden büyük kalmış işinki yerde duranı aşmaz.
export const firmadakiHamlar = async (db: Db, malzemeIdler: readonly number[]): Promise<{ malzemeId: number; uretimEmriId: number; sahip: number | null; miktar: string }[]> => malzemeIdler.length === 0 ? [] : db.sorgu(
  `SELECT n.malzeme AS "malzemeId", n.emir AS "uretimEmriId", s.sahip_firma_id AS sahip, sum(LEAST(n.m, b.m))::text AS miktar
     FROM (SELECT a.malzeme, a.emir, a.konum, a.parti, sum(a.m) AS m FROM (${EMIRLI_AKIS_SQL}) a JOIN stok_konum k ON k.id = a.konum AND k.firma_yeri
            WHERE a.statu IS NULL GROUP BY 1, 2, 3, 4 HAVING sum(a.m) > 0) n
     JOIN (SELECT b.malzeme_id, b.konum_id, b.parti_id, sum(b.miktar) AS m FROM stok_bakiye b
            WHERE b.malzeme_id = ANY($1::int[]) AND b.statu_id IS NULL AND b.miktar > 0 AND b.${KULLANILABILIR_SQL} GROUP BY 1, 2, 3) b
       ON b.malzeme_id = n.malzeme AND b.konum_id = n.konum AND b.parti_id IS NOT DISTINCT FROM n.parti
     LEFT JOIN stok_parti_sahibi s ON s.parti_id = n.parti
    GROUP BY 1, 2, 3`, [[...malzemeIdler]]);

// İşin kullanabileceği lotlardan (kendi lotu ya da işsiz lot) fabrikada kırmızı ve kararını bekleyen ham madde.
export const gidemeyenHam = async (db: Db, malzemeId: number, emirler: readonly number[]): Promise<{ red: string; bekleyen: string }> => (await db.tek<{ red: string; bekleyen: string }>(
  `SELECT COALESCE(sum(b.miktar) FILTER (WHERE b.kalite_durumu = 'red'), 0)::text AS red, COALESCE(sum(b.miktar) FILTER (WHERE b.kalite_durumu = 'karar_bekliyor'), 0)::text AS bekleyen
     FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
    WHERE b.malzeme_id = $1 AND b.statu_id IS NULL AND b.miktar > 0 AND b.kalite_durumu IN ('red', 'karar_bekliyor') AND NOT k.firma_yeri AND k.tur <> 'hurda'
      AND (p.uretim_emri_id IS NULL OR p.uretim_emri_id = ANY($2::int[])) AND ${HATALI_PAYI_DEGIL_SQL('b')}`, [malzemeId, [...emirler]]))!;

// Gidişin ham maddeyi aldığı yerler, son alınandan başlayarak; donen: aynı lottan önceki düzeltmelerin geri taşıdığı.
export interface HamKaynagi { malzemeId: number; partiId: number | null; konumId: number; aktif: boolean; giden: string; donen: string }
export const gidisinHamKaynaklari = (db: Db, g: { uretimEmriId: number; malzemeId: number; gidisKonumlari: readonly number[]; gidisId: number }): Promise<HamKaynagi[]> => db.sorgu<HamKaynagi>(
  `SELECT h.malzeme_id AS "malzemeId", h.parti_id::int AS "partiId", h.kaynak_konum_id AS "konumId", k.aktif AND NOT k.firma_yeri AS aktif, sum(h.miktar)::text AS giden,
          (SELECT COALESCE(sum(d.miktar), 0) FROM stok_hareketi d WHERE d.tur = 'transfer' AND d.uretim_emri_id = $1 AND d.malzeme_id = h.malzeme_id AND d.parti_id IS NOT DISTINCT FROM h.parti_id
              AND d.kaynak_statu_id IS NULL AND d.aciklama LIKE '${FASON_GIDIS_DUZELTMESI}%· gidis ' || $4::text)::text AS donen
     FROM stok_hareketi h JOIN stok_konum k ON k.id = h.kaynak_konum_id
    WHERE h.tur = 'transfer' AND h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.hedef_konum_id = ANY($3::int[]) AND h.hedef_statu_id IS NULL
      AND h.aciklama LIKE '${FASON_GONDERIMI}%· gidis ' || $4::text
    GROUP BY h.malzeme_id, h.parti_id, h.kaynak_konum_id, k.aktif, k.firma_yeri ORDER BY max(h.id) DESC`, [g.uretimEmriId, g.malzemeId, [...g.gidisKonumlari], String(g.gidisId)]);

// Aynı nedenle ayrılıp geri kaldırılmamış miktar.
export const nedeninAyirdigi = async (db: Db, r: { malzemeId: number; uretimEmriId: number; neden: string }): Promise<string> => (await db.tek<{ m: string }>(
  `SELECT COALESCE(sum(CASE tur WHEN 'ayir' THEN miktar ELSE -miktar END), 0)::text AS m FROM stok_rezerve_kaydi
    WHERE malzeme_id = $1 AND statu_id IS NULL AND uretim_emri_id = $2 AND neden = $3`, [r.malzemeId, r.uretimEmriId, r.neden]))!.m;

export const konumdakiHam = (db: Db, malzemeId: number, konumId: number): Promise<{ konumId: number; konumKod: string; partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }[]> => db.sorgu(
  `SELECT b.konum_id AS "konumId", k.kod AS "konumKod", b.parti_id::int AS "partiId", b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.statu_id IS NULL AND b.miktar > 0 AND b.${KULLANILABILIR_SQL} ORDER BY array_position(ARRAY['serbest', 'sartli'], b.kalite_durumu), b.ilk_giris, b.id`,
  [malzemeId, konumId]);

export const FASON_AKTARIMI = 'Fason aktarımı';
// Fason dönüşünün ve firmadan firmaya aktarımın düştüğü ham madde; hareketi iş emri kimliği taşımadığı için elle verilenle aynı görünür.
export const fasonDonusundeDusen = async (db: Db, emirler: readonly number[], malzemeId: number): Promise<string> => (await db.tek<{ miktar: string }>(
  `SELECT COALESCE(sum(h.miktar), 0)::text AS miktar FROM stok_hareketi h
    WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.uretim_emri_id = ANY($1::int[]) AND h.malzeme_id = $2 AND h.kaynak_statu_id IS NULL AND h.is_emri_id IS NULL
      AND (h.aciklama LIKE '${FASON_DONUSU_ONEKI}%' OR h.aciklama LIKE '${FASON_AKTARIMI} · emir %')
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [[...emirler], malzemeId]))!.miktar;

// İşin ürününün, sayılmayan konumlar dışında durduğu yerler. Kırmızı ve kararını bekleyen parça taşınıp dönemez, gösterilmez.
export const urununYerleri = (db: Db, malzemeId: number, emirler: readonly number[], haric: readonly number[]): Promise<{ yer: string; miktar: string }[]> => db.sorgu(
  `SELECT k.kod AS yer, trim_scale(sum(b.miktar))::text AS miktar
     FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.malzeme_id = $1 AND p.uretim_emri_id = ANY($2::int[]) AND b.konum_id <> ALL($3::int[]) AND b.miktar > 0 AND b.${KULLANILABILIR_SQL}
    GROUP BY k.kod ORDER BY k.kod`, [malzemeId, [...emirler], [...haric]]);
// Emirlerin ürününün işletmeye girişi (üretim girişi, op null), fasondan dönüşü (op dönüşün operasyonu, yazılmamışsa null) ve firmaya gidişi (gidisId fason
// kaydı). Son operasyonun sayımının yazdığı ürün işini bitirmiştir, gelmez.
export const urununFasonYolu = (db: Db, malzemeId: number, emirler: readonly number[]): Promise<{ yon: 'giris' | 'donus' | 'gidis'; op: number | null; gidisId: number | null; miktar: string }[]> => db.sorgu(
  `SELECT x.yon, CASE x.yon WHEN 'donus' THEN substring(h.aciklama FROM '^${FASON_DONUSU_ONEKI}.* · OP ([0-9]+)$')::int END AS op,
          CASE x.yon WHEN 'gidis' THEN substring(h.aciklama FROM '· gidis ([0-9]+)$')::int END AS "gidisId", sum(h.miktar)::text AS miktar
     FROM stok_hareketi h LEFT JOIN stok_konum kk ON kk.id = h.kaynak_konum_id LEFT JOIN stok_konum hk ON hk.id = h.hedef_konum_id
     CROSS JOIN LATERAL (SELECT CASE WHEN h.tur = 'giris' THEN 'giris' WHEN kk.firma_yeri THEN 'donus' ELSE 'gidis' END AS yon) x
    WHERE h.malzeme_id = $1 AND h.uretim_emri_id = ANY($2::int[]) AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      AND ((h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND NOT hk.firma_yeri AND COALESCE(h.aciklama, '') NOT LIKE '${URETIM_SAYIMI}%')
        OR (h.tur = 'transfer' AND COALESCE(kk.firma_yeri, false) <> COALESCE(hk.firma_yeri, false)))
    GROUP BY 1, 2, 3`, [malzemeId, [...emirler]]);
export const isletmedekiUrun = async (db: Db, malzemeId: number, emirler: readonly number[]): Promise<string> => (await db.tek<{ m: string }>(
  `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id
    WHERE b.malzeme_id = $1 AND p.uretim_emri_id = ANY($2::int[]) AND NOT k.firma_yeri AND b.miktar > 0 AND b.${KULLANILABILIR_SQL}`, [malzemeId, [...emirler]]))!.m;
