import type { Db } from '#cekirdek/db.ts';
import { aramaSade, icindeDeseni } from '#paylasilan/kayit-aramasi.ts';
import type { YazilanReworkIsi } from '#paylasilan/sozlesme/is-acma.ts';
import type { EmirDurumu, HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { KAPALI } from '../sorgular/ortak/sorgular.ts';

export interface IsAcmaEmirSatiri {
  id: number; emirNo: string; parcaNo: string; parcaAd: string; adet: number; durum: EmirDurumu; arsiv: boolean; baslamis: boolean;
  ustEmirNo: string | null; siparisSatiriId: number | null; surum: number;
}
const SECIM = `SELECT e.id, e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd", e.adet, e.durum, e.arsiv, e.surum,
    EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.durum <> 'bekliyor') AS baslamis,
    u.emir_no AS "ustEmirNo", e.siparis_satiri_id AS "siparisSatiriId"
  FROM uretim_emri e LEFT JOIN uretim_emri u ON u.id = e.ust_emir_id`;

// Aranmıyorsa yalnız açık kök emirler; aranıyorsa bitmiş, arşivdeki ve partiler de gelir (neden açılmadığı pencerede yazar). Açıklar önce.
// Malzemesi olmayan eski emrin adımı yoktur; ona iş bağlanamaz, listeye girmez.
export function isAcmaEmirleriniAra(db: Db, g: { ara: string | null; siparisSatirlari: readonly number[]; gizli: readonly number[]; sinir: number }): Promise<IsAcmaEmirSatiri[]> {
  return db.sorgu<IsAcmaEmirSatiri>(
    `${SECIM}
      WHERE NOT (e.id = ANY($1::int[])) AND e.malzeme_no IS NOT NULL
        AND CASE WHEN $2::text IS NULL THEN e.ust_emir_id IS NULL AND NOT e.arsiv AND NOT (${KAPALI})
                 ELSE public.arama_sade(e.emir_no) LIKE $2 OR public.arama_sade(e.parca_no) LIKE $2 OR public.arama_sade(e.parca_ad) LIKE $2
                   OR e.siparis_satiri_id = ANY($4::int[]) END
      ORDER BY COALESCE(public.arama_sade(e.emir_no) = $3, false) DESC, (e.arsiv OR ${KAPALI}), e.id DESC LIMIT $5`,
    [[...g.gizli], g.ara === null ? null : icindeDeseni(g.ara), g.ara === null ? null : aramaSade(g.ara), [...g.siparisSatirlari], g.sinir],
  );
}

export const isAcmaEmirleri = (db: Db, idler: readonly number[]): Promise<IsAcmaEmirSatiri[]> =>
  db.sorgu<IsAcmaEmirSatiri>(`${SECIM} WHERE e.id = ANY($1::int[]) ORDER BY e.id`, [[...idler]]);

export interface IsAcmaKaydi {
  id: number; adet: number; opNo: number; opAd: string; hurdaNedeniId: number; karar: HataliKarari | null;
  hedefEmirId: number; hedefEmirNo: string; hedefSurum: number; reworkIsEmriId: number | null; adimDolu: boolean; yazilanIs: YazilanReworkIsi | null; oneri: 'imzada' | 'bekliyor' | null;
}
// Karar bekleyenler ile rework kararı verilip adımı başlamamış olanlar. İptal ya da arşivdeki emirde adım doldurulamaz, kayıt gelmez.
export const isAcmaKayitlari = (db: Db, emirler: readonly number[], bosAdimAdi: string): Promise<IsAcmaKaydi[]> =>
  db.sorgu<IsAcmaKaydi>(
    `SELECT h.id, h.adet, i.op_no AS "opNo", i.ad AS "opAd", h.hurda_nedeni_id AS "hurdaNedeniId", h.karar,
            t.id AS "hedefEmirId", t.emir_no AS "hedefEmirNo", t.surum AS "hedefSurum", h.rework_is_emri_id AS "reworkIsEmriId",
            COALESCE(r.makine_id, r.kisi_id, r.fason_firma_id, r.istasyon_id) IS NOT NULL OR COALESCE(r.fason_firmasiz, false) AS "adimDolu",
            CASE WHEN h.karar = 'rework' AND r.ad <> $2 THEN json_build_object('ad', r.ad, 'operasyonTipiId', r.operasyon_tipi_id, 'ayarSuresiDk', r.ayar_suresi_dk::text,
              'birimSureDk', r.birim_sure_dk::text, 'aciklama', r.ek_aciklama) END AS "yazilanIs",
            (SELECT o.durum FROM uretim_emirleri_rework_onerisi o WHERE o.hatali_kaydi_id = h.id AND o.durum IN ('imzada', 'bekliyor')) AS oneri
       FROM uretim_emirleri_hatali_kaydi h
       JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
       JOIN uretim_emri t ON t.id = h.hedef_emir_id
       LEFT JOIN uretim_emirleri_is_emri r ON r.id = h.rework_is_emri_id
      WHERE h.iptal_zamani IS NULL AND (h.uretim_emri_id = ANY($1::int[]) OR h.hedef_emir_id = ANY($1::int[]))
        AND NOT t.arsiv AND t.durum <> 'iptal' AND (h.karar IS NULL OR (h.karar = 'rework' AND r.durum = 'bekliyor'))
      ORDER BY h.karar NULLS LAST, h.zaman, h.id`, [[...emirler], bosAdimAdi]);
