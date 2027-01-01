import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

export interface BekleyenReworkSatiri {
  hataliKaydiId: number; oneriId: number | null; adet: number; emirId: number; emirNo: string; parcaNo: string; parcaAd: string; emirAdedi: number; bitti: boolean;
  opNo: number; opAd: string; hurdaNedeniId: number; aciklama: string | null; hedefEmirId: number; hedefEmirNo: string; hedefSurum: number; reworkIsEmriId: number;
  kisiId: number; bekliyor: string; oncekiGeriVerme: string | null;
}
// Onay bekleyen öneriler ile öneriden önce karar verilmiş, adımı el değmemiş duran reworkler. Duran ve bitmiş emirde yapılacak iş yoktur.
export const bekleyenReworkler = (db: Db, bosAdimAdi: string): Promise<BekleyenReworkSatiri[]> =>
  db.sorgu<BekleyenReworkSatiri>(
    `SELECT h.id AS "hataliKaydiId", o.id AS "oneriId", h.adet, e.id AS "emirId", e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd", e.adet AS "emirAdedi",
            e.durum = 'bitti' AS bitti, i.op_no AS "opNo", i.ad AS "opAd", h.hurda_nedeni_id AS "hurdaNedeniId", h.aciklama,
            t.id AS "hedefEmirId", t.emir_no AS "hedefEmirNo", t.surum AS "hedefSurum", h.rework_is_emri_id AS "reworkIsEmriId",
            COALESCE(o.oneren_kisi_id, h.karar_kisi_id) AS "kisiId", ${zamanMetni('COALESCE(o.onaya_dustu, h.karar_zamani)')} AS bekliyor,
            (SELECT g.kapanis_nedeni FROM uretim_emirleri_rework_onerisi g WHERE g.hatali_kaydi_id = h.id AND g.durum = 'geri_verildi' ORDER BY g.id DESC LIMIT 1) AS "oncekiGeriVerme"
       FROM uretim_emirleri_hatali_kaydi h
       JOIN uretim_emri e ON e.id = h.uretim_emri_id
       JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
       JOIN uretim_emri t ON t.id = h.hedef_emir_id
       JOIN uretim_emirleri_is_emri r ON r.id = h.rework_is_emri_id
       LEFT JOIN uretim_emirleri_rework_onerisi o ON o.hatali_kaydi_id = h.id AND o.durum = 'bekliyor'
      WHERE h.iptal_zamani IS NULL AND NOT t.arsiv AND t.durum NOT IN ('iptal', 'bitti')
        AND (o.id IS NOT NULL
          OR (h.karar = 'rework' AND r.durum = 'bekliyor' AND r.ad = $1 AND COALESCE(r.makine_id, r.kisi_id, r.fason_firma_id, r.istasyon_id) IS NULL AND NOT COALESCE(r.fason_firmasiz, false)
            AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_rework_onerisi a WHERE a.hatali_kaydi_id = h.id AND a.durum = 'acildi')))
      ORDER BY h.id`, [bosAdimAdi]);

export interface TelafiAdayi { id: number; bitti: boolean; siparisSatiriId: number | null; sonKayip: string }
// Hurda, red ya da fason dönüşü olan emirlerin kökleri (kök: telafiKoku). Biten emir yalnız sipariş satırı varsa adaydır; eksiği telafi hesabı söyler.
export const telafiAdaylari = (db: Db): Promise<TelafiAdayi[]> =>
  db.sorgu<TelafiAdayi>(
    `WITH RECURSIVE kayip AS (
       SELECT s.emir_id, max(s.zaman) AS son FROM uretim_sayimi s WHERE s.tur IN ('hurda', 'red') GROUP BY s.emir_id HAVING sum(s.adet) > 0
       UNION ALL
       SELECT i.uretim_emri_id, max(f.zaman) FROM uretim_emirleri_fason_hareketi f JOIN uretim_emirleri_is_emri i ON i.id = f.is_emri_id WHERE f.yon = 'donus' GROUP BY 1
       UNION ALL
       SELECT i.uretim_emri_id, max(f.zaman) FROM uretim_emirleri_fason_aktarimi f JOIN uretim_emirleri_is_emri i ON i.id = f.is_emri_id WHERE f.hurda_adet > 0 GROUP BY 1
     ), yol AS (
       SELECT k.son, e.id, e.ust_emir_id, e.birlestigi_emir_id, 0 AS derinlik FROM (SELECT emir_id, max(son) AS son FROM kayip GROUP BY emir_id) k JOIN uretim_emri e ON e.id = k.emir_id
       UNION ALL
       SELECT y.son, u.id, u.ust_emir_id, u.birlestigi_emir_id, y.derinlik + 1 FROM yol y JOIN uretim_emri u
           ON u.id = COALESCE(y.birlestigi_emir_id, y.ust_emir_id) AND (y.birlestigi_emir_id IS NOT NULL OR NOT u.ust_kayit)
        WHERE y.derinlik < 50
     )
     SELECT e.id, e.durum = 'bitti' AS bitti, COALESCE(e.siparis_satiri_id, e.iade_siparis_satiri_id) AS "siparisSatiriId", ${zamanMetni('max(y.son)')} AS "sonKayip"
       FROM yol y JOIN uretim_emri e ON e.id = y.id
      WHERE NOT e.arsiv AND e.durum <> 'iptal' AND e.malzeme_no IS NOT NULL AND e.kaynak_rota_revizyonu_id IS NOT NULL AND (e.durum <> 'bitti' OR COALESCE(e.siparis_satiri_id, e.iade_siparis_satiri_id) IS NOT NULL)
        AND (e.birlestigi_emir_id IS NULL AND (e.ust_emir_id IS NULL OR (SELECT u.ust_kayit FROM uretim_emri u WHERE u.id = e.ust_emir_id)))
      GROUP BY e.id ORDER BY e.id`);

export async function vazgecilenler(db: Db, emirIdleri: readonly number[]): Promise<Map<number, number>> {
  return new Map((await db.sorgu<{ id: number; adet: number }>(
    'SELECT kaynak_emir_id AS id, sum(adet)::int AS adet FROM uretim_emirleri_telafi_vazgecisi WHERE kaynak_emir_id = ANY($1::int[]) GROUP BY kaynak_emir_id', [[...emirIdleri]])).map((v) => [v.id, v.adet]));
}
export async function vazgecisEkle(db: Db, v: { emirId: number; adet: number; neden: string; kisiId: number }): Promise<void> {
  await db.sorgu('INSERT INTO uretim_emirleri_telafi_vazgecisi (kaynak_emir_id, adet, neden, kisi_id) VALUES ($1, $2, $3, $4)', [v.emirId, v.adet, v.neden, v.kisiId]);
}
