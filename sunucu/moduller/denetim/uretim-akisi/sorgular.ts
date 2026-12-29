import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { UretimAkisiImleci, UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';

// 4248 G4c: Üretim akışının Gönderim satırları. Paket yazımı yayın durumunu değiştirince Arkon denetim ekine tek satır bırakır
// (olay 'paket-yayini', yayinda, isEmriId). Okuma tek yolla ve zaman aralığıyla sınırlıdır (denetim_kaydi_zaman dizini); gövde, parametre
// ve ekin öteki alanları dönmez (Risk G4c i).
export const PAKET_YAZIM_YOLU = '/arkon/belgeler/:depo/:kimlik/yaz';
// ekSira: yazımın ekleri içindeki sıra (1'den); satır kimliği denetim satırı + ek sırasıdır.
export interface PaketYayinSatiri extends UretimAkisiImleci { id: number; ekSira: number; zaman: string; kisiId: number | null; isEmriId: number; yayinda: boolean }

// 4276 (Risk B1): akışın öteki kaynaklarıyla aynı kol: pencere ($1 bas dahil, $2 bit hariç), imleçten sonrası ($3 an, $4 kimlik), en yeni $5 satır;
// sıra (an, kimlik metni bayt sırasıyla, azalan). Kimlik denetim satırı + ekteki sıra: bir yazımın iki eki olsa da imleç tekildir.
const KIMLIK = `d.id::text || ':' || lpad(e.n::text, 4, '0')`;

export function uretimAkisiPaketYayinlari(db: Db, p: UretimAkisiPenceresi): Promise<PaketYayinSatiri[]> {
  return db.sorgu<PaketYayinSatiri>(
    `SELECT d.id::float8 AS id, e.n::int AS "ekSira", ${zamanMetni('d.zaman')} AS zaman, d.kisi_id AS "kisiId", (e.ek->>'isEmriId')::int AS "isEmriId",
            (e.ek->>'yayinda')::boolean AS yayinda,
            to_char(d.zaman AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "imlecAni", ${KIMLIK} AS "imlecId"
       FROM denetim_kaydi d
       CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d.govde->'_ek') = 'array' THEN d.govde->'_ek' ELSE '[]'::jsonb END)
         WITH ORDINALITY AS e(ek, n)
      WHERE d.yol = $6 AND d.yontem = 'POST'
        AND e.ek->>'olay' = 'paket-yayini' AND jsonb_typeof(e.ek->'isEmriId') = 'number' AND jsonb_typeof(e.ek->'yayinda') = 'boolean'
        -- Emir kapsamı (5425): ekte emir değil adım yazılıdır.
        AND ($7::int[] IS NULL OR (e.ek->>'isEmriId')::int = ANY($7::int[]))
        AND d.zaman IS NOT NULL AND ($1::timestamptz IS NULL OR d.zaman >= $1::timestamptz) AND ($2::timestamptz IS NULL OR d.zaman < $2::timestamptz)
        AND ($3::timestamptz IS NULL OR d.zaman < $3::timestamptz OR (d.zaman = $3::timestamptz AND (${KIMLIK}) COLLATE "C" < $4::text))
      ORDER BY d.zaman DESC, (${KIMLIK}) COLLATE "C" DESC
      LIMIT $5`,
    [p.bas, p.bit, p.imlec?.an ?? null, p.imlec?.id ?? null, p.sinir, PAKET_YAZIM_YOLU, p.emir == null ? null : [...p.emir.isEmriIdleri]],
  );
}
