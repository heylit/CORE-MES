import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// 4248 G3: Üretim akışının Kalite satırları (ilk parça kararı, numune isteği ve kararı). Emir ve adım yalnız kimlikle döner;
// adlandırma akışındır. Numune adımı OP numarasıyla bilinir (iş emri kimliği yok); ilk parça kararı iş emrine yazılır.
export type KaliteAkisTuru =
  | 'ilk_parca_onay' | 'ilk_parca_ret' | 'numune_istendi' | 'numune_onay' | 'numune_ret' | 'numune_sapma';

export interface KaliteAkisSatiri {
  id: string;
  tur: KaliteAkisTuru;
  emirId: number;
  isEmriId: number | null;
  opNo: number | null;
  kisiId: number;
  adet: number | null;
  // Numune isteğinde ölçülecek balon sayısı.
  balon: number | null;
  kritik: boolean;
  gerekce: string | null;
  zaman: string;
}

// Kaynak başına pencere ve sınır akışın öteki kaynaklarıyla aynıdır: her kol en yeni `sinir` satırı, birleşim yine `sinir`.
export function uretimAkisiKaliteKayitlari(db: Db, bas: string, sinir: number): Promise<KaliteAkisSatiri[]> {
  return db.sorgu<KaliteAkisSatiri>(
    `SELECT b.id, b.tur, b.emir_id AS "emirId", b.is_emri_id AS "isEmriId", b.op_no AS "opNo", b.kisi_id AS "kisiId", b.adet, b.balon,
            b.kritik, b.gerekce, ${zamanMetni('b.an')} AS zaman
       FROM (
         (SELECT 'ip' || k.id AS id, 'ilk_parca_' || k.karar AS tur, k.uretim_emri_id AS emir_id, k.is_emri_id, NULL::int AS op_no,
                 k.kisi_id, k.adet, NULL::int AS balon, false AS kritik, NULL::text AS gerekce, k.zaman AS an
            FROM kalite_merkezi_ilk_parca_karari k WHERE k.zaman >= $1::timestamptz ORDER BY k.zaman DESC, k.id DESC LIMIT $2)
         UNION ALL
         (SELECT 'ni' || n.id, 'numune_istendi', n.uretim_emri_id, NULL, n.op_no, n.isteyen_id, NULL, cardinality(n.balonlar),
                 n.kritik, n.neden, n.istendi
            FROM kalite_merkezi_numune n WHERE n.istendi >= $1::timestamptz ORDER BY n.istendi DESC, n.id DESC LIMIT $2)
         UNION ALL
         (SELECT 'nk' || k.numune_id, 'numune_' || k.karar, n.uretim_emri_id, NULL, n.op_no, k.kisi_id, NULL, NULL, n.kritik, k."not", k.zaman
            FROM kalite_merkezi_numune_karari k JOIN kalite_merkezi_numune n ON n.id = k.numune_id
           WHERE k.zaman >= $1::timestamptz ORDER BY k.zaman DESC, k.numune_id DESC LIMIT $2)
       ) b
      ORDER BY b.an DESC, b.id DESC
      LIMIT $2`,
    [bas, sinir],
  );
}
