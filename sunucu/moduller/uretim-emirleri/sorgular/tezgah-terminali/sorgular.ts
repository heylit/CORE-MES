import type { Db } from '#cekirdek/db.ts';
import { ISO } from '../ortak/sorgular.ts';

// Örnek makine terminali (4289, Risk t1-t2): adımın bir andan bu yana yazılmış parçaları makine başına (makinesiz satır null).
// Türden bağımsız toplam: sağlam, hurda, karar bekleyen ve red; düzeltme (eksi) satırları toplamı düşürür.
export interface AdimMakineSayimi { makineId: number | null; adet: number }

export const adimMakineSayimlariGetir = (db: Db, isEmriId: number, baslangic: string): Promise<AdimMakineSayimi[]> =>
  db.sorgu<AdimMakineSayimi>(
    `SELECT makine_id AS "makineId", sum(adet)::int AS adet
       FROM uretim_sayimi
      WHERE is_emri_id = $1 AND zaman >= $2::timestamptz
      GROUP BY makine_id
      ORDER BY makine_id NULLS FIRST`,
    [isEmriId, baslangic],
  );

// 4289 D3 (Risk d10): makinede adımın kullanımları dar pencereyle. Adımın bu makinedeki ilk kullanım başı farkın penceresidir (duruş ve
// devam kullanımı yeniden açar); açık kullanımın kişisi işi açandır (Doğrudan yazımın kişisi). Makinenin son adımlı kullanımı durmuş işi bulur.
export interface MakineAdimKullanimi {
  isEmriId: number; uretimEmriId: number; ilkBaslama: string; acikBaslama: string | null; acikKisiId: number | null; cevrimdeParca: number | null;
}
export const makineAdimKullanimiGetir = (db: Db, makineId: number, isEmriId: number): Promise<MakineAdimKullanimi | null> =>
  db.tek<MakineAdimKullanimi>(
    `SELECT k.is_emri_id AS "isEmriId", min(k.emir_id) AS "uretimEmriId",
            ${ISO('min(k.baslama)')} AS "ilkBaslama",
            ${ISO('max(k.baslama) FILTER (WHERE k.bitis IS NULL)')} AS "acikBaslama",
            max(k.kisi_id) FILTER (WHERE k.bitis IS NULL) AS "acikKisiId",
            (SELECT i.cevrimde_parca FROM uretim_emirleri_is_emri i WHERE i.id = k.is_emri_id) AS "cevrimdeParca"
       FROM uretim_emirleri_makine_kullanimi k
      WHERE k.makine_id = $1 AND k.is_emri_id = $2
      GROUP BY k.is_emri_id`,
    [makineId, isEmriId],
  );

export const makineSonKullanimiGetir = (db: Db, makineId: number): Promise<{ isEmriId: number | null; bitis: string | null } | null> =>
  db.tek<{ isEmriId: number | null; bitis: string | null }>(
    `SELECT k.is_emri_id AS "isEmriId", ${ISO('k.bitis')} AS bitis
       FROM uretim_emirleri_makine_kullanimi k
      WHERE k.makine_id = $1 AND k.is_emri_id IS NOT NULL
      ORDER BY k.baslama DESC, k.id DESC
      LIMIT 1`,
    [makineId],
  );
