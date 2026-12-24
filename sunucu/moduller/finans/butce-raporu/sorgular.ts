import type { Db } from '#cekirdek/db.ts';
import type { ButceGiderKalemi } from '#paylasilan/sozlesme/finans.ts';

// Yılın kâr zarar belgeleri; açılış bakiyesi gider değildir. İadenin kategorisi, birimi, kalemi ve siparişi iade edilen belgenindir.
export interface YilBelgesi {
  id: number; asilId: number; yon: 'gelir' | 'gider'; iade: boolean; kategori: string; ay: number; tutar: string; kur: string; firmaId: number | null;
  birimNo: number | null; kalem: ButceGiderKalemi | null; siparisli: boolean;
}
export const yilBelgeleri = (db: Db, yil: number) => db.sorgu<YilBelgesi>(
  `SELECT b.id, a.id AS "asilId", a.yon, b.tur = 'iade' AS iade, a.kategori, extract(month FROM b.belge_tarihi)::int AS ay, b.tutar::text AS tutar, b.kur::text AS kur,
          b.firma_id AS "firmaId", a.butce_birim_no AS "birimNo", a.butce_kalemi AS kalem, a.satin_alma_talep_id IS NOT NULL AS siparisli
     FROM finans_belge b JOIN finans_belge a ON a.id = coalesce(b.iade_belge_id, b.id)
    WHERE b.durum <> 'iptal' AND b.tur <> 'acilis' AND b.belge_tarihi >= make_date($1, 1, 1) AND b.belge_tarihi < make_date($1 + 1, 1, 1)
    ORDER BY b.id`, [yil]);

export interface SiparisliBelgeSatiri { belgeId: number; talepId: string; teklifId: string; kdvHaricTutar: string; paraBirimi: string; kur: string; tarih: string; kategori: string; kalem: ButceGiderKalemi | null }
export const siparisliBelgeler = (db: Db) => db.sorgu<SiparisliBelgeSatiri>(
  `SELECT b.id AS "belgeId", b.satin_alma_talep_id AS "talepId", b.satin_alma_teklif_id AS "teklifId", b.tutar::text AS "kdvHaricTutar",
          rtrim(b.para_birimi) AS "paraBirimi", b.kur::text AS kur, to_char(b.belge_tarihi, 'YYYY-MM-DD') AS tarih, b.kategori, b.butce_kalemi AS kalem
     FROM finans_belge b
    WHERE b.satin_alma_talep_id IS NOT NULL AND b.yon = 'gider' AND b.tur <> 'iade' AND b.durum <> 'iptal'
    ORDER BY b.id`);
