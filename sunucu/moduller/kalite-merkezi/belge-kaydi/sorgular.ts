import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KmFaiIcerigi, KmFaiSecimi, KmOlcumRaporu, KmUygunlukIcerigi, KmUygunlukSevki } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { ILK_PARCA_NEDENI } from '../olcum-isleri/kurallar.ts';
import { DUSEN_ISARETI, SAYILAN } from '../olcum-cevabi/sorgular.ts';

export interface RaporResmi { id: number; ad: string; merkezBelgeId: number; ozet: string; aktif: boolean; olculdu: boolean }
export function emrinResimleri(db: Db, emirIdler: readonly number[], malzemeNo: number): Promise<RaporResmi[]> {
  return db.sorgu(
    `SELECT r.id, r.ad, r.merkez_belge_id AS "merkezBelgeId", r.ozet, r.aktif,
            EXISTS (SELECT 1 FROM kalite_merkezi_balon b JOIN kalite_merkezi_olcum o ON o.balon_id = b.id WHERE b.resim_id = r.id AND o.uretim_emri_id = ANY($1::int[])) AS olculdu
       FROM kalite_merkezi_resim r WHERE r.malzeme_no = $2 ORDER BY r.id`, [emirIdler, malzemeNo]);
}

export interface RaporOlcumu {
  balonId: number; kaldirildi: boolean; id: number; deger: string | null; nitel: 'gecer' | 'gecmez' | null; kisiId: number; zaman: string; aletId: number | null; dustu: boolean;
  adet: number; enAz: string | null; enCok: string | null; disi: number; yanlis: number;
}
// Balon başına emirlerin son ölçümü (düşürülme işaretiyle); sayılan ölçümlerinin adedi, aralığı ve balonun bugünkü sınırı dışında kalanları.
export function raporOlcumleri(db: Db, emirIdler: readonly number[]): Promise<RaporOlcumu[]> {
  return db.sorgu(
    `SELECT DISTINCT ON (o.balon_id) o.balon_id AS "balonId", NOT bl.aktif AS kaldirildi, o.id::int AS id, o.deger::text AS deger, o.nitel, o.kisi_id AS "kisiId", ${zamanMetni('o.zaman')} AS zaman,
            o.olcu_aleti_id AS "aletId", ${DUSEN_ISARETI('o')}, coalesce(t.adet, 0) AS adet, t.en_az::text AS "enAz", t.en_cok::text AS "enCok", coalesce(t.disi, 0) AS disi, s.toplam - coalesce(t.adet, 0) AS yanlis
       FROM kalite_merkezi_olcum o JOIN kalite_merkezi_balon bl ON bl.id = o.balon_id
       LEFT JOIN (SELECT o.balon_id, count(*)::int AS adet, min(o.deger) AS en_az, max(o.deger) AS en_cok,
                         (count(*) FILTER (WHERE o.nitel = 'gecmez' OR o.deger < b.alt OR o.deger > b.ust))::int AS disi
                    FROM kalite_merkezi_olcum o JOIN kalite_merkezi_balon b ON b.id = o.balon_id WHERE o.uretim_emri_id = ANY($1::int[]) AND ${SAYILAN('o')} GROUP BY o.balon_id) t ON t.balon_id = o.balon_id
       JOIN (SELECT balon_id, count(*)::int AS toplam FROM kalite_merkezi_olcum WHERE uretim_emri_id = ANY($1::int[]) GROUP BY balon_id) s ON s.balon_id = o.balon_id
      WHERE o.uretim_emri_id = ANY($1::int[]) ORDER BY o.balon_id, o.id DESC`, [emirIdler]);
}

export interface IlkParcaOnayOlcumu {
  balonId: number; kaldirildi: boolean; kararId: number; esas: boolean; tamamlar: boolean; id: number; deger: string | null; nitel: 'gecer' | 'gecmez' | null; kisiId: number; zaman: string; aletId: number | null; dustu: boolean;
}
// Onaylanmış ilk parça kararlarının dönemindeki ölçümler: dönem, adımın bir önceki kararından bu karara kadardır; hazırlık yeniden ilk parça
// istediyse istek anından başlar. Karar, gördüğü son ölçümün kimliğiyle; bu alandan önceki kararda zamanla kesilir. Balon ve karar başına son ölçüm.
// esas: adımın son onayı, istek varsa istekten sonraki ilk onay (bekleyen parçası olmasa da). tamamlar: dönemi seri üretimi kapsamayan karar;
// önceki karar onaysa ve istek anı yoksa arada seri parça ölçülmüş olabilir. Periyodik numune seri parçasıdır, girmez. Adımsız ölçüm, başka
// adımın onayından sonraysa hangi parçanın olduğu bilinmez, girmez.
export function ilkParcaOnayOlcumleri(
  db: Db, uretimEmriId: number, adimlar: readonly { isEmriId: number; opNo: number }[], yenidenIstendi: readonly (string | null)[],
): Promise<IlkParcaOnayOlcumu[]> {
  return db.sorgu(
    `WITH karar AS (
       SELECT a.is_emri_id, a.op_no, a.yeniden, k.id, k.karar, k.zaman, k.olcu_durumu IS NOT NULL AS kimlikli, coalesce(k.son_olcum_id, 0) AS son,
              lag(k.karar) OVER d AS once_karar, lag(k.zaman) OVER d AS once_zaman, lag(k.olcu_durumu IS NOT NULL) OVER d AS once_kimlikli, lag(coalesce(k.son_olcum_id, 0)) OVER d AS once_son,
              CASE WHEN a.yeniden IS NULL THEN max(k.id) FILTER (WHERE k.karar = 'onay') OVER t ELSE min(k.id) FILTER (WHERE k.karar = 'onay' AND k.zaman > a.yeniden) OVER t END AS esas
         FROM unnest($2::int[], $3::int[], $5::timestamptz[]) AS a(is_emri_id, op_no, yeniden)
         JOIN kalite_merkezi_ilk_parca_karari k ON k.uretim_emri_id = $1 AND (k.is_emri_id = a.is_emri_id OR k.is_emri_id IS NULL)
          AND (k.olcu_durumu IS NOT NULL OR k.adet > 0 OR k.zaman > a.yeniden)
       WINDOW d AS (PARTITION BY a.is_emri_id ORDER BY k.id), t AS (PARTITION BY a.is_emri_id)),
     donem AS (SELECT *, coalesce(zaman > yeniden AND (once_zaman IS NULL OR once_zaman <= yeniden), false) AS yeniden_ilk FROM karar WHERE karar = 'onay')
     SELECT DISTINCT ON (o.balon_id, k.id) o.balon_id AS "balonId", NOT b.aktif AS kaldirildi, k.id::int AS "kararId", coalesce(k.id = k.esas, false) AS esas,
            k.once_karar IS DISTINCT FROM 'onay' OR k.yeniden_ilk AS tamamlar, o.id::int AS id, o.deger::text AS deger, o.nitel, o.kisi_id AS "kisiId",
            ${zamanMetni('o.zaman')} AS zaman, o.olcu_aleti_id AS "aletId", ${DUSEN_ISARETI('o')}
       FROM donem k
       JOIN kalite_merkezi_olcum o ON o.uretim_emri_id = $1
        AND CASE WHEN k.kimlikli THEN o.id <= k.son ELSE o.zaman <= k.zaman END
        AND (k.once_zaman IS NULL OR CASE WHEN k.once_kimlikli THEN o.id > k.once_son ELSE o.zaman > k.once_zaman END)
        AND (NOT k.yeniden_ilk OR o.zaman > k.yeniden)
       JOIN kalite_merkezi_balon b ON b.id = o.balon_id
       LEFT JOIN kalite_merkezi_numune n ON n.id = o.numune_id
      WHERE (n.id IS NULL OR n.neden = $4) AND coalesce(o.is_emri_id = k.is_emri_id, n.op_no = k.op_no,
              NOT EXISTS (SELECT 1 FROM kalite_merkezi_ilk_parca_karari e WHERE e.uretim_emri_id = $1 AND e.karar = 'onay' AND e.is_emri_id <> k.is_emri_id AND e.zaman < o.zaman))
      ORDER BY o.balon_id, k.id, o.id DESC`,
    [uretimEmriId, adimlar.map((a) => a.isEmriId), adimlar.map((a) => a.opNo), ILK_PARCA_NEDENI, yenidenIstendi]);
}

// Parçaya ya da emirlere bağlanmış sertifika ve test raporları (Belgeler); arşivdeki girmez.
export function faiBelgeleri(db: Db, g: { emirKimlikleri: readonly string[]; emirNolari: readonly string[]; parcaNo: string }, turler: readonly string[]): Promise<{ tur: string; no: string; gecerlilik: string | null; parcadan: boolean }[]> {
  return db.sorgu(
    `SELECT govde->>'tur' AS tur, govde->'bagli'->>'col' = 'parca' AS parcadan, coalesce(nullif(btrim(govde->>'belgeNo'), ''), govde->>'ad', '') AS no, nullif(btrim(govde->>'gecerlilik'), '') AS gecerlilik
       FROM kalite_merkezi_belge
      WHERE koleksiyon = 'belge' AND govde->>'tur' = ANY($4::text[]) AND coalesce(govde->>'arsiv', '') <> 'true'
        AND ((govde->'bagli'->>'col' = 'emir' AND (govde->'bagli'->>'id' = ANY($1::text[]) OR btrim(govde->'bagli'->>'no') = ANY($2::text[])))
          OR (govde->'bagli'->>'col' = 'parca' AND $3 <> '' AND btrim(coalesce(govde->'bagli'->>'parcaNo', govde->'bagli'->>'no')) = $3))
      ORDER BY 1, 3, kimlik`, [g.emirKimlikleri, g.emirNolari, g.parcaNo, turler]);
}

// Sapmayla kabul edilmiş numuneler, op başına sayısıyla.
export function sapmaliNumuneler(db: Db, emirIdler: readonly number[]): Promise<{ emirId: number; opNo: number; adet: number }[]> {
  return db.sorgu(
    `SELECT n.uretim_emri_id AS "emirId", n.op_no AS "opNo", count(*)::int AS adet FROM kalite_merkezi_numune n JOIN kalite_merkezi_numune_karari k ON k.numune_id = n.id
      WHERE n.uretim_emri_id = ANY($1::int[]) AND k.karar = 'sapma' GROUP BY n.uretim_emri_id, n.op_no ORDER BY n.uretim_emri_id, n.op_no`, [emirIdler]);
}
export function sinirDisiIlkParcalar(db: Db, emirIdler: readonly number[]): Promise<{ emirId: number; isEmriId: number | null; olcu: number }[]> {
  return db.sorgu(
    `SELECT uretim_emri_id AS "emirId", is_emri_id AS "isEmriId", sinir_disi_olcu AS olcu FROM kalite_merkezi_ilk_parca_karari
      WHERE uretim_emri_id = ANY($1::int[]) AND karar = 'onay' AND sinir_disi_olcu > 0 ORDER BY uretim_emri_id, id`, [emirIdler]);
}
export function ncrGovdeleri(db: Db, kimlikler: readonly string[]): Promise<{ kimlik: string; govde: Record<string, unknown> }[]> {
  return db.sorgu("SELECT kimlik, govde FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = ANY($1::text[]) AND govde IS NOT NULL ORDER BY kimlik", [kimlikler]);
}

export async function belgeNoVarMi(db: Db, no: string): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM kalite_merkezi_cikan_belge WHERE no = $1', [no])) !== null;
}

export type BelgeTuru = 'olcum-raporu' | 'fai' | 'uygunluk';
export interface CikanBelgeSatiri { id: number; no: string; kisiId: number; zaman: string; neden: string | null; bekleyen: string[] }
const BELGE = `id, no, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman, neden, bekleyen`;
export async function belgeEkle(
  db: Db, g: { tur: BelgeTuru; no: string; uretimEmriId: number; icerik: KmOlcumRaporu | (KmFaiIcerigi & KmFaiSecimi) | (KmUygunlukIcerigi & { kalemId: number }); pdfOzeti: string; bekleyen: readonly string[]; neden: string | null; kisiId: number },
): Promise<CikanBelgeSatiri> {
  return (await db.tek<CikanBelgeSatiri>(
    `INSERT INTO kalite_merkezi_cikan_belge (tur, no, uretim_emri_id, icerik, pdf_ozeti, bekleyen, neden, kisi_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${BELGE}`,
    [g.tur, g.no, g.uretimEmriId, JSON.stringify(g.icerik), g.pdfOzeti, JSON.stringify(g.bekleyen), g.neden, g.kisiId]))!;
}
export function emrinBelgeleri(db: Db, uretimEmriId: number, tur: BelgeTuru): Promise<CikanBelgeSatiri[]> {
  return db.sorgu(`SELECT ${BELGE} FROM kalite_merkezi_cikan_belge WHERE uretim_emri_id = $1 AND tur = $2 ORDER BY id DESC`, [uretimEmriId, tur]);
}
export async function belgelerinSevkleri(db: Db, uretimEmriId: number): Promise<Map<number, KmUygunlukSevki>> {
  const satirlar = await db.sorgu<{ id: number; sevk: KmUygunlukSevki }>(
    `SELECT b.id, s AS sevk FROM kalite_merkezi_cikan_belge b CROSS JOIN LATERAL jsonb_array_elements(b.icerik->'sevkler') s
     WHERE b.uretim_emri_id = $1 AND b.tur = 'uygunluk' AND s->'kalemId' = b.icerik->'kalemId'`, [uretimEmriId]);
  return new Map(satirlar.map((s) => [s.id, s.sevk]));
}
export const belgeOzeti = (db: Db, id: number): Promise<{ pdfOzeti: string } | null> =>
  db.tek('SELECT pdf_ozeti AS "pdfOzeti" FROM kalite_merkezi_cikan_belge WHERE id = $1', [id]);
