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
// $6 emir kapsamıdır (5425).
const AKIS_KOLU = (an: string, kimlik: string, emir: string): string => `($6::int IS NULL OR ${emir} = $6::int) AND ${AKIS_PENCERESI(an, kimlik)}`;
const AKIS_PENCERESI = (an: string, kimlik: string): string =>
  `${an} IS NOT NULL AND ($1::timestamptz IS NULL OR ${an} >= $1::timestamptz) AND ($2::timestamptz IS NULL OR ${an} < $2::timestamptz)
   AND ($3::timestamptz IS NULL OR ${an} < $3::timestamptz OR (${an} = $3::timestamptz AND (${kimlik}) COLLATE "C" < $4::text))
   ORDER BY ${an} DESC, (${kimlik}) COLLATE "C" DESC LIMIT $5`;
const AKIS_IMLEC_ANI = (an: string): string => `to_char(${an} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const akisParametreleri = (p: UretimAkisiPenceresi): unknown[] => [p.bas, p.bit, p.imlec?.an ?? null, p.imlec?.id ?? null, p.sinir, p.emir?.id ?? null];

// Kaynak başına pencere, imleç ve sınır akışın öteki kaynaklarıyla aynıdır: her kol en yeni `sinir` satırı, birleşim yine `sinir`.
export function uretimAkisiKaliteKayitlari(db: Db, p: UretimAkisiPenceresi): Promise<KaliteAkisSatiri[]> {
  return db.sorgu<KaliteAkisSatiri>(
    `SELECT b.id, b.tur, b.emir_id AS "emirId", b.is_emri_id AS "isEmriId", b.op_no AS "opNo", b.kisi_id AS "kisiId", b.adet, b.balon,
            b.kritik, b.gerekce, ${zamanMetni('b.an')} AS zaman, ${AKIS_IMLEC_ANI('b.an')} AS "imlecAni", b.id AS "imlecId"
       FROM (
         (SELECT 'ip' || k.id AS id, 'ilk_parca_' || k.karar AS tur, k.uretim_emri_id AS emir_id, k.is_emri_id, NULL::int AS op_no,
                 k.kisi_id, k.adet, NULL::int AS balon, false AS kritik, k.gerekce, k.zaman AS an
            FROM kalite_merkezi_ilk_parca_karari k WHERE ${AKIS_KOLU('k.zaman', "'ip' || k.id", 'k.uretim_emri_id')})
         UNION ALL
         (SELECT 'ni' || n.id, 'numune_istendi', n.uretim_emri_id, NULL, n.op_no, n.isteyen_id, NULL, cardinality(n.balonlar),
                 n.kritik, n.neden, n.istendi
            FROM kalite_merkezi_numune n WHERE ${AKIS_KOLU('n.istendi', "'ni' || n.id", 'n.uretim_emri_id')})
         UNION ALL
         (SELECT 'nk' || k.numune_id, 'numune_' || k.karar, n.uretim_emri_id, NULL, n.op_no, k.kisi_id, NULL, NULL, n.kritik, k."not", k.zaman
            FROM kalite_merkezi_numune_karari k JOIN kalite_merkezi_numune n ON n.id = k.numune_id
           WHERE ${AKIS_KOLU('k.zaman', "'nk' || k.numune_id", 'n.uretim_emri_id')})
       ) b
      ORDER BY b.an DESC, b.id COLLATE "C" DESC LIMIT $5`,
    akisParametreleri(p),
  );
}

// 5425: uygunsuzluğun açılışı, kararı ve karardan ayrı yapılan kapanışı; kayıt sürümlerinden okunur (geçmiş, son sürüm belgenin kendisi).
// Emre bağ kaynak emir kimliği ya da emir alanındaki numaradır; numarayı akış çözer. Silinmiş kayıt gelmez. Açılışta verilmiş karar
// açılış satırında yazar. Karantinanın kendisi stok hareketidir, burada yinelenmez.
export type UygunsuzlukAkisTuru = 'uygunsuzluk_acildi' | 'uygunsuzluk_karari' | 'uygunsuzluk_kapandi';
export interface UygunsuzlukAkisSatiri extends UretimAkisiImleci {
  id: string; tur: UygunsuzlukAkisTuru; zaman: string;
  no: string; emirId: number | null; emirNo: string | null; kisiId: number | null; karar: string | null; gerekce: string | null;
}
export function uygunsuzlukAkisKayitlari(db: Db, p: UretimAkisiPenceresi, g: { emirNo: string | null; kapali: string; kararsiz: string }): Promise<UygunsuzlukAkisSatiri[]> {
  const kimlik = "s.tur || ':' || s.kimlik || ':' || s.surum";
  return db.sorgu<UygunsuzlukAkisSatiri>(
    `WITH bagli AS (
       SELECT kimlik, govde, surum, degistiren_id, degisti, coalesce(nullif(btrim(govde->>'no'), ''), kimlik) AS no, nullif(btrim(govde->>'emir'), '') AS emir_no,
              CASE WHEN jsonb_typeof(govde->'kaynakEmirId') = 'number' THEN (govde->>'kaynakEmirId')::numeric::int END AS emir_id
         FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND govde IS NOT NULL
     ), surum AS (
       SELECT b.kimlik, b.no, b.emir_id, b.emir_no, v.surum, v.kisi_id, v.an, v.durum, nullif(nullif(btrim(v.mrb), ''), $9) AS karar, nullif(btrim(v.gerekce), '') AS gerekce
         FROM bagli b CROSS JOIN LATERAL (
           SELECT g.surum, g.yazan_id AS kisi_id, g.yazildi AS an, g.govde->>'durum' AS durum, g.govde->>'mrb' AS mrb, g.govde->>'mrbGerekce' AS gerekce
             FROM kalite_merkezi_belge_gecmisi g WHERE g.koleksiyon = 'ncr' AND g.kimlik = b.kimlik
           UNION ALL SELECT b.surum, b.degistiren_id, b.degisti, b.govde->>'durum', b.govde->>'mrb', b.govde->>'mrbGerekce') v
        WHERE (b.emir_id IS NOT NULL OR b.emir_no IS NOT NULL) AND ($6::int IS NULL OR b.emir_id = $6::int OR (b.emir_id IS NULL AND b.emir_no = $7::text))
     ), izli AS (
       SELECT *, row_number() OVER w AS sira, lag(karar) OVER w AS onceki_karar, lag(durum) OVER w AS onceki_durum FROM surum WINDOW w AS (PARTITION BY kimlik ORDER BY surum)
     ), s AS (
       SELECT i.*, t.tur FROM izli i CROSS JOIN LATERAL (
         SELECT 'uygunsuzluk_acildi' AS tur WHERE i.sira = 1
         UNION ALL SELECT 'uygunsuzluk_karari' WHERE i.sira > 1 AND i.karar IS NOT NULL AND i.karar IS DISTINCT FROM i.onceki_karar
         UNION ALL SELECT 'uygunsuzluk_kapandi' WHERE i.sira > 1 AND i.durum = $8 AND i.onceki_durum IS DISTINCT FROM $8 AND i.karar IS NOT DISTINCT FROM i.onceki_karar) t
     )
     SELECT ${kimlik} AS id, s.tur, ${zamanMetni('s.an')} AS zaman, ${AKIS_IMLEC_ANI('s.an')} AS "imlecAni", ${kimlik} AS "imlecId", s.no, s.emir_id AS "emirId", s.emir_no AS "emirNo",
            s.kisi_id AS "kisiId", s.karar, CASE WHEN s.tur <> 'uygunsuzluk_kapandi' THEN s.gerekce END AS gerekce
       FROM s WHERE ${AKIS_PENCERESI('s.an', kimlik)}`,
    [...akisParametreleri(p), g.emirNo, g.kapali, g.kararsiz],
  );
}
