import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { FASON_GONDERIMI } from '../uretim/sorgular.ts';

// 5415: fasona gidecek parçanın bırakılması. Satır anahtarı konum, malzeme, statü ve partidir; kalite girmez, çünkü kararı bekleyen parça
// yerinden oynamamıştır.
export interface FasonDevriHam {
  id: number; no: string; birakmaKimligi: string; konumId: number; malzemeId: number; partiId: number | null; statuId: number | null; uretimEmriId: number; isEmriId: number;
  opNo: number; adimAd: string | null; hedefKonumId: number | null; miktar: string; isinPayi: string; birimMiktar: string; etiketId: number | null; hareketSirasi: number; islem: string; satir: string; an: number; kisiId: number; zaman: string;
}
export type FasonDevriOlayTuru = 'alindi' | 'geri_cekildi';
export interface FasonDevriOlayiHam {
  id: number; devirId: number; tur: FasonDevriOlayTuru; miktar: string; eksikMiktar: string | null; neden: string | null; elle: boolean; teslimId: number | null; hedefKonumId: number | null;
  kaynakKimligi: string; hareketSirasi: number; islem: string; an: number; kisiId: number; zaman: string;
}
const SATIR = (konum: string, malzeme: string, statu: string, parti: string): string => `concat_ws(':', ${konum}, ${malzeme}, coalesce(${statu}, 0), coalesce(${parti}, 0))`;
const AN = (t: string): string => `(extract(epoch FROM ${t}.zaman) * 1000000)::float8 AS an`;
const DEVIR = `SELECT d.id, d.no, d.birakma_kimligi AS "birakmaKimligi", d.konum_id AS "konumId", d.malzeme_id AS "malzemeId", d.parti_id::int AS "partiId", d.statu_id AS "statuId",
  d.uretim_emri_id AS "uretimEmriId", d.is_emri_id AS "isEmriId", d.op_no AS "opNo", d.adim_ad AS "adimAd", d.hedef_konum_id AS "hedefKonumId", d.miktar::text AS miktar,
  d.isin_payi::text AS "isinPayi", d.birim_miktar AS "birimMiktar", d.etiket_id AS "etiketId", d.hareket_sirasi::float8 AS "hareketSirasi", d.islem_kimligi::text AS islem,
  ${SATIR('d.konum_id', 'd.malzeme_id', 'd.statu_id', 'd.parti_id')} AS satir, ${AN('d')}, d.kisi_id AS "kisiId", ${zamanMetni('d.zaman')} AS zaman FROM stok_fason_devri d`;
const OLAY = `SELECT o.id, o.devir_id AS "devirId", o.tur, o.miktar::text AS miktar, o.eksik_miktar::text AS "eksikMiktar", o.neden, o.elle, o.teslim_id AS "teslimId", t.hedef_konum_id AS "hedefKonumId",
  o.kaynak_kimligi AS "kaynakKimligi", o.hareket_sirasi::float8 AS "hareketSirasi", o.islem_kimligi::text AS islem, ${AN('o')}, o.kisi_id AS "kisiId", ${zamanMetni('o.zaman')} AS zaman
  FROM stok_fason_devri_olayi o LEFT JOIN stok_teslim t ON t.id = o.teslim_id`;

// Açık adedi izlenecek devirler. Doldurmuş olan da okunur: bir satırda bekleyen kayıt varsa, sayım düşüşünü o sırada hangi kaydın yüklendiği
// ancak ikisi birlikte izlenince bulunur.
export const izlenenDevirler = (db: Db, isEmirleri: readonly number[]): Promise<FasonDevriHam[]> => (isEmirleri.length === 0 ? Promise.resolve([]) : db.sorgu(
  `WITH acik AS (SELECT DISTINCT a.konum_id, a.malzeme_id, coalesce(a.statu_id, 0) AS statu, coalesce(a.parti_id, 0) AS parti FROM stok_fason_devri a
      WHERE a.is_emri_id = ANY($1::int[]) AND a.miktar > coalesce((SELECT sum(o.miktar) FROM stok_fason_devri_olayi o WHERE o.devir_id = a.id), 0))
   ${DEVIR} WHERE d.is_emri_id = ANY($1::int[]) AND (d.konum_id, d.malzeme_id, coalesce(d.statu_id, 0), coalesce(d.parti_id, 0)) IN (SELECT * FROM acik) ORDER BY d.id`, [[...isEmirleri]]));
// Yerde sevkiyat alanına götürülmüş parça kaydı var mı; yoksa açık adet hiç hesaplanmaz.
export const goturulenVarMi = async (db: Db, konumId: number): Promise<boolean> => (await db.tek<{ v: boolean }>(
  `SELECT EXISTS (SELECT 1 FROM stok_fason_devri d WHERE d.konum_id = $1 AND d.hedef_konum_id IS NOT NULL
     AND d.miktar > coalesce((SELECT sum(o.miktar) FROM stok_fason_devri_olayi o WHERE o.devir_id = d.id), 0)) AS v`, [konumId]))!.v;
export const devirBul = (db: Db, id: number): Promise<FasonDevriHam | null> => db.tek(`${DEVIR} WHERE d.id = $1`, [id]);
export const birakmaninDevirleri = (db: Db, birakmaKimligi: string): Promise<FasonDevriHam[]> => db.sorgu(`${DEVIR} WHERE d.birakma_kimligi = $1 ORDER BY d.sira`, [birakmaKimligi]);
export const emrinDevirleri = (db: Db, uretimEmriId: number): Promise<FasonDevriHam[]> => db.sorgu(`${DEVIR} WHERE d.uretim_emri_id = $1 ORDER BY d.id`, [uretimEmriId]);
export const devirOlaylari = (db: Db, devirler: readonly number[]): Promise<FasonDevriOlayiHam[]> => (
  devirler.length === 0 ? Promise.resolve([]) : db.sorgu(`${OLAY} WHERE o.devir_id = ANY($1::int[]) ORDER BY o.id`, [[...devirler]]));
export const kaynaktanDevirOlaylari = (db: Db, kaynakKimligi: string): Promise<FasonDevriOlayiHam[]> => db.sorgu(`${OLAY} WHERE o.kaynak_kimligi = $1 ORDER BY o.id`, [kaynakKimligi]);
// Etiketin satırındaki son bırakma; etikette yazacak yer ondan okunur.
export const etiketlerinDevirleri = (db: Db, etiketler: readonly number[]): Promise<{ etiketId: number; hedefKonumId: number | null; isEmriId: number }[]> => (etiketler.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT e.id AS "etiketId", d.hedef_konum_id AS "hedefKonumId", d.is_emri_id AS "isEmriId" FROM stok_uretim_etiketi e
     JOIN LATERAL (SELECT x.hedef_konum_id, x.is_emri_id FROM stok_fason_devri x
                    WHERE x.uretim_emri_id = e.uretim_emri_id AND x.konum_id = e.konum_id AND x.malzeme_id = e.malzeme_id AND x.op_no = e.hedef_op_no
                      AND x.parti_id IS NOT DISTINCT FROM e.parti_id AND x.statu_id IS NOT DISTINCT FROM e.statu_id ORDER BY x.id DESC LIMIT 1) d ON true
    WHERE e.id = ANY($1::int[])`, [[...etiketler]]));

type DevirSatiri = Pick<FasonDevriHam, 'satir' | 'konumId' | 'malzemeId' | 'statuId' | 'partiId' | 'hareketSirasi'>;
// Verilen satırların, satırdaki en eski devirden sonraki net değişimi, işlem ve üretim emri başına. Aynı yerde kalite değiştiren hareket sıfırlanır.
export const devirSatirIslemleri = (db: Db, satirlar: readonly DevirSatiri[]): Promise<{ satir: string; islem: string; sira: number; net: string; uretimEmriId: number | null }[]> => (satirlar.length === 0 ? Promise.resolve([]) : db.sorgu(
  `WITH s AS (SELECT konum, malzeme, nullif(statu, 0) AS statu, nullif(parti, 0) AS parti, min(sira) AS sira
                FROM unnest($1::int[], $2::int[], $3::int[], $4::bigint[], $5::bigint[]) AS u(konum, malzeme, statu, parti, sira) GROUP BY 1, 2, 3, 4),
     h AS (SELECT s.konum, s.malzeme, s.statu, s.parti, x.id, x.uretim_emri_id AS emir,
                  (CASE WHEN x.hedef_konum_id = s.konum AND x.hedef_statu_id IS NOT DISTINCT FROM s.statu AND coalesce(x.hedef_parti_id, x.parti_id) IS NOT DISTINCT FROM s.parti THEN x.miktar ELSE 0 END)
                - (CASE WHEN x.kaynak_konum_id = s.konum AND x.kaynak_statu_id IS NOT DISTINCT FROM s.statu AND x.parti_id IS NOT DISTINCT FROM s.parti THEN x.miktar ELSE 0 END) AS net
             FROM s JOIN stok_hareketi x ON x.malzeme_id = s.malzeme AND x.id > s.sira AND s.konum IN (x.kaynak_konum_id, x.hedef_konum_id))
   SELECT ${SATIR('h.konum', 'h.malzeme', 'h.statu', 'h.parti')} AS satir, coalesce(f.islem_kimligi::text, 'h' || h.id) AS islem, max(h.id)::float8 AS sira, sum(h.net)::text AS net, h.emir AS "uretimEmriId"
     FROM h LEFT JOIN stok_hareket_fisi_satiri fs ON fs.hareket_id = h.id LEFT JOIN stok_hareket_fisi f ON f.id = fs.fis_id
    WHERE h.net <> 0 GROUP BY 1, 2, h.emir ORDER BY 3`,
  [satirlar.map((x) => x.konumId), satirlar.map((x) => x.malzemeId), satirlar.map((x) => x.statuId ?? 0), satirlar.map((x) => x.partiId ?? 0), satirlar.map((x) => x.hareketSirasi)]));
export const devirSatirBakiyeleri = (db: Db, satirlar: readonly DevirSatiri[]): Promise<{ satir: string; miktar: string }[]> => (satirlar.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT ${SATIR('b.konum_id', 'b.malzeme_id', 'b.statu_id', 'b.parti_id')} AS satir, sum(b.miktar)::text AS miktar FROM stok_bakiye b
    WHERE (b.konum_id, b.malzeme_id) IN (SELECT * FROM unnest($1::int[], $2::int[])) AND b.miktar <> 0 GROUP BY 1`, [satirlar.map((x) => x.konumId), satirlar.map((x) => x.malzemeId)]));

// Fason gidişinin istasyonlardan aldığı parça, satır başına. Taşıma açıklamasındaki gidiş kimliğinden tanınır (fasonGidisLotlari ile aynı bağ).
// eksi: satırın gidişten sonraki eksisi; sayılmadan gönderilen (4560) parça istasyonda hiç görünmemiştir.
export interface GidenIstasyonSatiri { konumId: number; istasyonId: number; malzemeId: number; statuId: number | null; partiId: number | null; miktar: string; eksi: string }
export const gidisinIstasyonSatirlari = (db: Db, g: { uretimEmriId: number; hareketId: number }): Promise<GidenIstasyonSatiri[]> => db.sorgu(
  `SELECT h.kaynak_konum_id AS "konumId", k.istasyon_id AS "istasyonId", h.malzeme_id AS "malzemeId", h.kaynak_statu_id AS "statuId", h.parti_id::int AS "partiId", sum(h.miktar)::text AS miktar,
          (SELECT COALESCE(-sum(b.miktar), 0)::text FROM stok_bakiye b WHERE b.konum_id = h.kaynak_konum_id AND b.malzeme_id = h.malzeme_id AND b.miktar < 0
              AND b.statu_id IS NOT DISTINCT FROM h.kaynak_statu_id AND b.parti_id IS NOT DISTINCT FROM h.parti_id) AS eksi
     FROM stok_hareketi h JOIN stok_konum k ON k.id = h.kaynak_konum_id AND k.istasyon_id IS NOT NULL
    WHERE h.tur = 'transfer' AND h.uretim_emri_id = $1 AND h.aciklama LIKE '${FASON_GONDERIMI}%· gidis ' || $2::text
    GROUP BY h.kaynak_konum_id, k.istasyon_id, h.malzeme_id, h.kaynak_statu_id, h.parti_id ORDER BY 1, 3, 4, 5`, [g.uretimEmriId, String(g.hareketId)]);

const SON_HAREKET = '(SELECT coalesce(max(h.id), 0) FROM stok_hareketi h)';
export type FasonDevriYeni = Omit<FasonDevriHam, 'id' | 'no' | 'hareketSirasi' | 'islem' | 'satir' | 'an' | 'zaman'> & { sira: number };
export const fasonDevriYaz = async (db: Db, d: FasonDevriYeni): Promise<number> => (await db.tek<{ id: number }>(
  `INSERT INTO stok_fason_devri (birakma_kimligi, sira, konum_id, malzeme_id, parti_id, statu_id, uretim_emri_id, is_emri_id, op_no, adim_ad, hedef_konum_id, miktar, birim_miktar, etiket_id, kisi_id, isin_payi, hareket_sirasi)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, ${SON_HAREKET}) RETURNING id`,
  [d.birakmaKimligi, d.sira, d.konumId, d.malzemeId, d.partiId, d.statuId, d.uretimEmriId, d.isEmriId, d.opNo, d.adimAd, d.hedefKonumId, d.miktar, d.birimMiktar, d.etiketId, d.kisiId, d.isinPayi]))!.id;
export interface FasonDevriOlayiYeni { devirId: number; tur: FasonDevriOlayTuru; miktar: string; eksikMiktar?: string | null; neden?: string | null; elle?: boolean; teslimId?: number | null; kaynakKimligi: string; kisiId: number }
// hareketSirasi: olayın stok hareketi aynı işlemde önce yazıldıysa ikisi zaten aynı işlemde ölçülür.
export const fasonDevriOlayiYaz = async (db: Db, o: FasonDevriOlayiYeni): Promise<number> => (await db.tek<{ id: number }>(
  `INSERT INTO stok_fason_devri_olayi (devir_id, tur, miktar, eksik_miktar, neden, elle, teslim_id, kaynak_kimligi, kisi_id, hareket_sirasi)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, ${SON_HAREKET}) RETURNING id`,
  [o.devirId, o.tur, o.miktar, o.eksikMiktar ?? null, o.neden ?? null, o.elle === true, o.teslimId ?? null, o.kaynakKimligi, o.kisiId]))!.id;
