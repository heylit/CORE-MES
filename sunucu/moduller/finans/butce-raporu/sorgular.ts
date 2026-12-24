import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { ButceGiderKalemi } from '#paylasilan/sozlesme/finans.ts';
import type { YilButcesiKalemi } from '#paylasilan/sozlesme/yil-butcesi.ts';

// Yılın kâr zarar belgeleri; açılış bakiyesi gider değildir. İadenin kategorisi, birimi, kalemi ve siparişi iade edilen belgenindir.
export interface YilBelgesi {
  id: number; asilId: number; yon: 'gelir' | 'gider'; iade: boolean; kategori: string; ay: number; tutar: string; kur: string; firmaId: number | null;
  birimNo: number | null; kalem: ButceGiderKalemi | null; siparisli: boolean; belgeNo: string | null; tarih: string;
}
export const yilBelgeleri = (db: Db, yil: number) => db.sorgu<YilBelgesi>(
  `SELECT b.id, a.id AS "asilId", a.yon, b.tur = 'iade' AS iade, a.kategori, extract(month FROM b.belge_tarihi)::int AS ay, b.tutar::text AS tutar, b.kur::text AS kur,
          b.firma_id AS "firmaId", a.butce_birim_no AS "birimNo", a.butce_kalemi AS kalem, a.satin_alma_talep_id IS NOT NULL AS siparisli,
          b.belge_no AS "belgeNo", to_char(b.belge_tarihi, 'YYYY-MM-DD') AS tarih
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

export interface SapmaNotuSatiri { ay: number; birim: 'hepsi' | number | null; kalem: YilButcesiKalemi; neden: string; onlem: string | null; butce: string; gerceklesen: string; kisiId: number; zaman: string }
export const sapmaNotlari = async (db: Db, yil: number, ay: number): Promise<SapmaNotuSatiri[]> => (await db.sorgu<Omit<SapmaNotuSatiri, 'birim'> & { butun: boolean; birimNo: number | null }>(
  `SELECT ay, butun_birimler AS butun, birim_no AS "birimNo", kalem, neden, onlem, butce::text AS butce, gerceklesen::text AS gerceklesen, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman
     FROM finans_butce_sapma_notu WHERE yil = $1 AND ay <= $2 ORDER BY id DESC`, [yil, ay])).map(({ butun, birimNo, ...n }) => ({ ...n, birim: butun ? 'hepsi' : birimNo }));
export const sapmaNotuEkle = (db: Db, n: { yil: number; ay: number; birim: 'hepsi' | number | null; kalem: YilButcesiKalemi; neden: string; onlem: string | null; butceId: number; butce: string; gerceklesen: string }, kisi: number) => db.tek<{ id: number }>(
  `INSERT INTO finans_butce_sapma_notu (yil, ay, butun_birimler, birim_no, kalem, neden, onlem, butce_id, butce, gerceklesen, kisi_id)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
  [n.yil, n.ay, n.birim === 'hepsi', n.birim === 'hepsi' ? null : n.birim, n.kalem, n.neden, n.onlem, n.butceId, n.butce, n.gerceklesen, kisi]);
