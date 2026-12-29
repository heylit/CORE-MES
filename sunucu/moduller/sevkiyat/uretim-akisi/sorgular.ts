import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { UretimAkisiImleci, UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { FIRMA_ALDI } from '../sorgular.ts';

// 5425: Üretim akışının sevk satırları: emrin ürünü sevke hazır, listeden çıkarıldı, teslim edildi. Yalnız adet, zaman, kişi ve belge no
// döner; müşteri, adres, araç ve şoför okunmaz (Risk Ş1). Depodan çıkış stok hareketidir, burada yinelenmez.
export type SevkAkisTuru = 'sevke_hazir' | 'sevkten_cikarildi' | 'teslim_edildi' | 'firma_aldi';
export interface SevkAkisSatiri extends UretimAkisiImleci {
  id: string; tur: SevkAkisTuru; zaman: string; emirId: number; adet: string | null; kisiId: number | null; belgeNo: string | null;
}

// Pencere, imleç ve sıra akışın öteki kaynaklarıyla aynıdır ($1 bas dahil, $2 bit hariç, $3 $4 imleç, $5 sınır, $6 emir).
const AKIS_KOLU = (an: string, kimlik: string): string =>
  `${an} IS NOT NULL AND ($1::timestamptz IS NULL OR ${an} >= $1::timestamptz) AND ($2::timestamptz IS NULL OR ${an} < $2::timestamptz)
   AND ($3::timestamptz IS NULL OR ${an} < $3::timestamptz OR (${an} = $3::timestamptz AND (${kimlik}) COLLATE "C" < $4::text))
   ORDER BY ${an} DESC, (${kimlik}) COLLATE "C" DESC LIMIT $5`;
const URUN_KALEMI = "b.kaynak = 'urun' AND ($6::int IS NULL OR b.uretim_emri_id = $6::int)";
const TESLIM_ANI = `CASE WHEN ${FIRMA_ALDI} THEN b.depo_zamani ELSE i.durum_zamani END`;

// Bölünen kalemin parçaları aynı hazır oluşu taşır: tek satır, adetleri toplanır. Adedi yazılmamış kalem emri bitmeden bırakılmıştır, hazır değildir.
export function uretimAkisiSevkleri(db: Db, p: UretimAkisiPenceresi): Promise<SevkAkisSatiri[]> {
  return db.sorgu<SevkAkisSatiri>(
    `SELECT s.id, s.tur, ${zamanMetni('s.an')} AS zaman, to_char(s.an AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "imlecAni", s.id AS "imlecId",
            s.emir_id AS "emirId", trim_scale(s.adet)::text AS adet, s.kisi_id AS "kisiId", s.belge_no AS "belgeNo"
       FROM (
         (SELECT 'vh' || h.id AS id, 'sevke_hazir' AS tur, h.an, h.emir_id, h.adet, NULL::int AS kisi_id, NULL::text AS belge_no
            FROM (SELECT min(b.id) AS id, b.hazir_zamani AS an, b.uretim_emri_id AS emir_id, sum(b.adet) AS adet
                    FROM sevkiyat_bekleyen b WHERE ${URUN_KALEMI} AND b.adet IS NOT NULL GROUP BY b.uretim_emri_id, b.hazir_zamani) h
           WHERE ${AKIS_KOLU('h.an', "'vh' || h.id")})
         UNION ALL
         (SELECT 'vk' || b.id, 'sevkten_cikarildi', b.kaldirildi, b.uretim_emri_id, b.adet, b.kaldiran_kisi_id, NULL
            FROM sevkiyat_bekleyen b WHERE ${URUN_KALEMI} AND ${AKIS_KOLU('b.kaldirildi', "'vk' || b.id")})
         UNION ALL
         (SELECT 'vt' || b.id, CASE WHEN ${FIRMA_ALDI} THEN 'firma_aldi' ELSE 'teslim_edildi' END, ${TESLIM_ANI}, b.uretim_emri_id, b.adet,
                 CASE WHEN ${FIRMA_ALDI} THEN b.depo_kisi_id ELSE i.sonuc_kisi_id END, nullif(btrim(i.belge_no), '')
            FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
           WHERE ${URUN_KALEMI} AND (${FIRMA_ALDI} OR (i.durum = 'tamamlandi' AND i.iptal_edildi IS NULL)) AND ${AKIS_KOLU(TESLIM_ANI, "'vt' || b.id")})
       ) s
      ORDER BY s.an DESC, s.id COLLATE "C" DESC LIMIT $5`,
    [p.bas, p.bit, p.imlec?.an ?? null, p.imlec?.id ?? null, p.sinir, p.emir?.id ?? null],
  );
}
