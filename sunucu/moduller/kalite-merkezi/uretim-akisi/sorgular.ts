import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { UretimAkisiImleci, UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';

// 4248 G3: Üretim akışının Kalite satırları (ilk parça kararı, numune isteği ve kararı). Emir ve adım yalnız kimlikle döner;
// adlandırma akışındır. Numune adımı OP numarasıyla bilinir (iş emri kimliği yok); ilk parça kararı iş emrine yazılır.
export type KaliteAkisTuru =
  | 'ilk_parca_onay' | 'ilk_parca_ret' | 'numune_istendi' | 'numune_onay' | 'numune_ret' | 'numune_sapma';

export interface KaliteAkisSatiri extends UretimAkisiImleci {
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

// 4276: üretim akışı kolu: pencere ($1 bas dahil, $2 bit hariç), imleçten sonrası ($3 an, $4 kimlik), en yeni $5 satır; sıra kolda ve
// birleşimde aynı (an, kimlik metni bayt sırasıyla, azalan). Kalıp uretim-emirleri AKIS_KOLU ile aynıdır (akış parti testleri ikisini de sınar).
const AKIS_KOLU = (an: string, kimlik: string): string =>
  `${an} IS NOT NULL AND ($1::timestamptz IS NULL OR ${an} >= $1::timestamptz) AND ($2::timestamptz IS NULL OR ${an} < $2::timestamptz)
   AND ($3::timestamptz IS NULL OR ${an} < $3::timestamptz OR (${an} = $3::timestamptz AND (${kimlik}) COLLATE "C" < $4::text))
   ORDER BY ${an} DESC, (${kimlik}) COLLATE "C" DESC LIMIT $5`;
const AKIS_IMLEC_ANI = (an: string): string => `to_char(${an} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const akisParametreleri = (p: UretimAkisiPenceresi): unknown[] => [p.bas, p.bit, p.imlec?.an ?? null, p.imlec?.id ?? null, p.sinir];

// Kaynak başına pencere, imleç ve sınır akışın öteki kaynaklarıyla aynıdır: her kol en yeni `sinir` satırı, birleşim yine `sinir`.
export function uretimAkisiKaliteKayitlari(db: Db, p: UretimAkisiPenceresi): Promise<KaliteAkisSatiri[]> {
  return db.sorgu<KaliteAkisSatiri>(
    `SELECT b.id, b.tur, b.emir_id AS "emirId", b.is_emri_id AS "isEmriId", b.op_no AS "opNo", b.kisi_id AS "kisiId", b.adet, b.balon,
            b.kritik, b.gerekce, ${zamanMetni('b.an')} AS zaman, ${AKIS_IMLEC_ANI('b.an')} AS "imlecAni", b.id AS "imlecId"
       FROM (
         (SELECT 'ip' || k.id AS id, 'ilk_parca_' || k.karar AS tur, k.uretim_emri_id AS emir_id, k.is_emri_id, NULL::int AS op_no,
                 k.kisi_id, k.adet, NULL::int AS balon, false AS kritik, NULL::text AS gerekce, k.zaman AS an
            FROM kalite_merkezi_ilk_parca_karari k WHERE ${AKIS_KOLU('k.zaman', "'ip' || k.id")})
         UNION ALL
         (SELECT 'ni' || n.id, 'numune_istendi', n.uretim_emri_id, NULL, n.op_no, n.isteyen_id, NULL, cardinality(n.balonlar),
                 n.kritik, n.neden, n.istendi
            FROM kalite_merkezi_numune n WHERE ${AKIS_KOLU('n.istendi', "'ni' || n.id")})
         UNION ALL
         (SELECT 'nk' || k.numune_id, 'numune_' || k.karar, n.uretim_emri_id, NULL, n.op_no, k.kisi_id, NULL, NULL, n.kritik, k."not", k.zaman
            FROM kalite_merkezi_numune_karari k JOIN kalite_merkezi_numune n ON n.id = k.numune_id
           WHERE ${AKIS_KOLU('k.zaman', "'nk' || k.numune_id")})
       ) b
      ORDER BY b.an DESC, b.id COLLATE "C" DESC LIMIT $5`,
    akisParametreleri(p),
  );
}
