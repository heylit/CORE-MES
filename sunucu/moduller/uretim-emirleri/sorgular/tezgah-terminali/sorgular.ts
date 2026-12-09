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

// 4289 D3 (Risk 2. tur): öncülü olmayan adıma (ilk adım, dal başı) aşım uyarısı yoktur; Doğrudan yazım kalanı emir adedinden sınırlar.
// Öncül kuralı aşım sorgusuyla aynı (akis asimlarGetir): bağımsız adımın öncülü sayılmaz (Risk D3 2. tur notu); dal satırı olan adımda
// öncül listesi, olmayanda emirde sırası küçük adım. Sayılan: sağlam ve karar bekleyen.
export interface DalBasiDurumu { adet: number; adetCarpani: number | null; onculVar: boolean; sayilan: number }
export const dalBasiDurumuGetir = (db: Db, isEmriId: number): Promise<DalBasiDurumu | null> =>
  db.tek<DalBasiDurumu>(
    `SELECT e.adet, d.adet_carpani AS "adetCarpani",
            CASE WHEN i.bagimlilik = 'bagimsiz' THEN false
                 WHEN d.is_emri_id IS NOT NULL
                 THEN EXISTS (SELECT 1 FROM uretim_emirleri_is_emri_onculu o WHERE o.is_emri_id = i.id)
                 ELSE EXISTS (SELECT 1 FROM uretim_emirleri_is_emri p WHERE p.uretim_emri_id = i.uretim_emri_id AND p.sira < i.sira) END AS "onculVar",
            (SELECT coalesce(sum(s.adet), 0)::int FROM uretim_sayimi s WHERE s.is_emri_id = i.id AND s.tur IN ('saglam', 'karar_bekliyor')) AS sayilan
       FROM uretim_emirleri_is_emri i
       JOIN uretim_emri e ON e.id = i.uretim_emri_id
       LEFT JOIN uretim_emirleri_is_emri_dali d ON d.is_emri_id = i.id
      WHERE i.id = $1`,
    [isEmriId],
  );

