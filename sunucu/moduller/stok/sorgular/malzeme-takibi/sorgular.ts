import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KonumTuru, MalzemeIstegiDurumu, TeslimDurumu } from '#paylasilan/sozlesme/stok.ts';
import { ISTEK_SECIMI, type IstekHam } from '../toplama/sorgular.ts';

// Kalanı yeni istekle açılan istekler tek zincirdir: kalanın kimliği kapanan isteğin kimliğinin başı ve `~k<id>` ekidir, aynı isteğin sonraki
// kalanı `.2`, `.3` diye sürer. Ek kişinin yazdığı kimlikte de geçebileceği için üst isteğin kimliğiyle birlikte aranır; kalan üstünden sonra
// açılır, kendini ya da sonrakini gösteren kimlik zincir kurmaz (yoksa sorgu bitmez).
export type ZincirHam = IstekHam & { kok: number };
const EN_COK_KALAN = 20;
export const istekZincirleri = (db: Db, idler: readonly number[]): Promise<ZincirHam[]> =>
  idler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `WITH RECURSIVE ata AS (
       SELECT id AS bas, id, kaynak_kimligi, 0 AS adim FROM stok_malzeme_istegi WHERE id = ANY($1::int[])
       UNION ALL
       SELECT a.bas, u.id, u.kaynak_kimligi, a.adim + 1 FROM ata a
         JOIN stok_malzeme_istegi u ON u.id < a.id AND u.id = substring(a.kaynak_kimligi FROM '~k(\\d{1,9})(?:\\.\\d+)?$')::int
          AND starts_with(a.kaynak_kimligi, left(u.kaynak_kimligi, 100) || '~k' || u.id)
     ), zincir AS (
       SELECT id AS kok, id, kaynak_kimligi FROM (SELECT DISTINCT ON (bas) id, kaynak_kimligi FROM ata ORDER BY bas, adim DESC) k
       UNION
       SELECT z.kok, a.id, a.kaynak_kimligi FROM zincir z CROSS JOIN generate_series(1, ${String(EN_COK_KALAN)}) n
         JOIN stok_malzeme_istegi a ON a.id > z.id AND a.kaynak_kimligi = left(z.kaynak_kimligi, 100) || '~k' || z.id || CASE WHEN n = 1 THEN '' ELSE '.' || n END
     )
     SELECT z.kok, x.* FROM zincir z JOIN LATERAL (${ISTEK_SECIMI} WHERE i.id = z.id) x ON true ORDER BY z.kok, x.id`, [[...idler]]);

interface TakipUcu { konumId: number; kod: string; ad: string | null; tur: KonumTuru; istasyonId: number | null }
interface TakipLotu { partiId: number | null; lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null; partiEmirId: number | null }
export interface TakipTeslimiHam extends TakipLotu {
  id: number; no: string; istekId: number | null; malzemeId: number; miktar: string; alinan: string | null; durum: TeslimDurumu; aciklama: string | null; redNedeni: string | null;
  uretimEmriId: number | null; isEmriId: number | null; hareketId: number | null; hareketKisiId: number | null; gonderenKisiId: number; kapatanKisiId: number | null; gonderim: string; kapanis: string | null;
  surum: number; okutarak: boolean; itirazli: boolean; duzeltildi: boolean; iadeNo: string | null; kaynak: TakipUcu; hedef: TakipUcu;
}
const UC = (k: string): string => `json_build_object('konumId', ${k}.id, 'kod', ${k}.kod, 'ad', ${k}.ad, 'tur', ${k}.tur, 'istasyonId', ${k}.istasyon_id)`;
const LOT = `p.id AS "partiId", p.lot_no AS "lotNo", p.tedarikci_parti_no AS "tedarikciPartiNo", p.dokum_no AS "dokumNo", p.uretim_emri_id AS "partiEmirId"`;
// Teslim geri alınınca kapatan geri alanla ezilir; teslim alan hareketin kişisidir. Akıştan düzeltmede yerine yazılan teslim eskisinin kimliğini taşır.
export const takipTeslimleri = (db: Db, s: { istekIdler: readonly number[]; idler: readonly number[] }): Promise<TakipTeslimiHam[]> =>
  s.istekIdler.length + s.idler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT t.id, t.no, t.istek_id AS "istekId", t.malzeme_id AS "malzemeId", t.miktar, t.alinan, t.durum, t.aciklama, t.red_nedeni AS "redNedeni", t.uretim_emri_id AS "uretimEmriId",
            t.is_emri_id AS "isEmriId", t.hareket_id AS "hareketId", h.kisi_id AS "hareketKisiId", t.gonderen_kisi_id AS "gonderenKisiId", t.kapatan_kisi_id AS "kapatanKisiId",
            ${zamanMetni('t.gonderim')} AS gonderim, ${zamanMetni('t.kapanis')} AS kapanis, t.surum, t.okutarak, t.itiraz_nedeni IS NOT NULL AS itirazli, ia.no AS "iadeNo",
            t.durum = 'iptal' AND EXISTS (SELECT 1 FROM stok_teslim y WHERE y.kaynak_kimligi IN ('kisi:' || t.kapatan_kisi_id || ':akis-duzelt:' || t.hareket_id, 'kisi:' || t.kapatan_kisi_id || ':akis-duzelt-teslim:' || t.id)) AS duzeltildi,
            ${UC('kk')} AS kaynak, ${UC('hk')} AS hedef, ${LOT}
       FROM stok_teslim t JOIN stok_konum kk ON kk.id = t.kaynak_konum_id JOIN stok_konum hk ON hk.id = t.hedef_konum_id
       LEFT JOIN stok_parti p ON p.id = t.parti_id LEFT JOIN stok_hareketi h ON h.id = t.hareket_id LEFT JOIN stok_teslim ia ON ia.id = t.iade_teslim_id
      WHERE t.istek_id = ANY($1::int[]) OR t.id = ANY($2::int[]) ORDER BY t.gonderim, t.id`, [[...s.istekIdler], [...s.idler]]);

export interface TakipSepetiHam extends TakipLotu {
  id: number; istekId: number | null; malzemeId: number; kisiId: number; miktar: string; eklenme: string; kaynak: TakipUcu | null; hedef: TakipUcu | null; kartEmirId: number | null;
}
export const takipSepetleri = (db: Db, s: { istekIdler: readonly number[]; idler: readonly number[] }): Promise<TakipSepetiHam[]> =>
  s.istekIdler.length + s.idler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT s.id, s.istek_id AS "istekId", s.malzeme_id AS "malzemeId", s.kisi_id AS "kisiId", s.miktar, ${zamanMetni('s.eklenme')} AS eklenme, r.uretim_emri_id AS "kartEmirId",
            CASE WHEN kk.id IS NOT NULL THEN ${UC('kk')} END AS kaynak, CASE WHEN hk.id IS NOT NULL THEN ${UC('hk')} END AS hedef, ${LOT}
       FROM stok_sepet_satiri s LEFT JOIN stok_konum kk ON kk.id = s.kaynak_konum_id LEFT JOIN stok_konum hk ON hk.id = s.hedef_konum_id LEFT JOIN stok_parti p ON p.id = s.parti_id
       LEFT JOIN stok_refakat_partisi r ON r.id = s.refakat_partisi_id
      WHERE s.istek_id = ANY($1::int[]) OR s.id = ANY($2::int[]) ORDER BY s.eklenme, s.id`, [[...s.istekIdler], [...s.idler]]);

// Kişinin görebileceği isteklerin süzgeci; `istasyonlar` null ise istasyonu olan bütün istekler. İstasyonsuz isteği yalnız isteyen ve depo görür.
export interface GorusSuzgeci { kisiId: number; hepsi: boolean; istasyonlar: readonly number[] | null }
const GORUS = `($1::boolean OR i.kisi_id = $2 OR ($3::int[] IS NULL AND (i.istasyon_id IS NOT NULL OR i.kaynak_istasyon_id IS NOT NULL))
  OR i.istasyon_id = ANY($3::int[]) OR i.kaynak_istasyon_id = ANY($3::int[]))`;
const gorus = (g: GorusSuzgeci): unknown[] => [g.hepsi, g.kisiId, g.istasyonlar === null ? null : [...g.istasyonlar]];
const ACIK = `i.durum IN ('acik', 'stok_yok', 'hazirlaniyor', 'hazirlandi')`;

export interface BaskaIstekHam { id: number; no: string; malzemeId: number; kisiId: number; istasyonId: number | null; uretimEmriId: number | null; miktar: string; acilis: string; durum: MalzemeIstegiDurumu }
export const malzemeninAcikIstekleri = (db: Db, g: GorusSuzgeci, malzemeIdler: readonly number[]): Promise<BaskaIstekHam[]> =>
  malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT i.id, i.no, i.malzeme_id AS "malzemeId", i.kisi_id AS "kisiId", i.istasyon_id AS "istasyonId", i.uretim_emri_id AS "uretimEmriId", i.miktar, ${zamanMetni('i.acilis')} AS acilis, i.durum
       FROM stok_malzeme_istegi i WHERE i.malzeme_id = ANY($4::int[]) AND ${ACIK} AND ${GORUS} ORDER BY i.acilis, i.id`, [...gorus(g), [...malzemeIdler]]);

// Takip'in satırları: açık istekler hep, kişinin kapanan istekleri 30 gün, götürdüğü ve aldığı 7 gün. Yarım kalan işler sınıra önce girer.
// Sınırdan bir fazla okunur: çağıran sınıra takıldığını buradan bilir.
export const takiptekiIstekler = (db: Db, g: GorusSuzgeci, sinir: number): Promise<number[]> =>
  db.sorgu<{ id: number }>(
    `SELECT i.id FROM stok_malzeme_istegi i WHERE (${ACIK} AND ${GORUS}) OR (i.kisi_id = $2 AND i.guncelleme > now() - interval '30 days')
      ORDER BY ${ACIK} DESC, (i.kisi_id = $2) DESC, i.acilis DESC, i.id DESC LIMIT $4`, [...gorus(g), sinir + 1]).then((l) => l.map((x) => x.id));
export const takiptekiTeslimler = (db: Db, kisiId: number, sinir: number): Promise<{ id: number; istekId: number | null }[]> =>
  db.sorgu(
    `SELECT t.id, t.istek_id AS "istekId" FROM stok_teslim t LEFT JOIN stok_hareketi h ON h.id = t.hareket_id
      WHERE (t.durum = 'yolda' AND t.gonderen_kisi_id = $1)
         OR (t.kapanis > now() - interval '7 days' AND (t.gonderen_kisi_id = $1 OR t.kapatan_kisi_id = $1 OR h.kisi_id = $1))
      ORDER BY (t.durum = 'yolda') DESC, t.gonderim DESC, t.id DESC LIMIT $2`, [kisiId, sinir + 1]);
