import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { UretimAkisiImleci, UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';

// 4248 G4: Üretim akışının SmartES satırları: CORE'a yazılmamış ya da duruş nedeni eşlenmeden yazılmış hareketler. Yazılan hareket akışta
// zaten Üretim satırıdır; burada yalnız kişinin bakması gerekenler. Hata metni dönmez: CORE komutunun ham iletisidir (kısıt ve tablo adı
// taşıyabilir); akış sabit metin gösterir (Risk G4 madde 1). İş emri SmartES numarasından giden kutusuyla bulunur (bulunamazsa boş).
export interface SmartesAkisSatiri extends UretimAkisiImleci {
  smartesId: number;
  sira: number;
  tur: string;
  durum: 'bekliyor' | 'kisi-bekliyor' | 'yazildi' | 'hata' | 'inceleme';
  durusEslenmemis: boolean;
  aktiviteAdi: string | null;
  smartesKullanici: string | null;
  kisiId: number | null;
  isEmriId: number | null;
  isEmriNo: string | null;
  makineKodu: string | null;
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
// Hareketin kimliği (smartes_id, sira) metindir; sira sabit genişlikte (sözlük sırası sayı sırası).
const KIMLIK = "h.smartes_id::text || ':' || lpad(h.sira::text, 10, '0')";

export function uretimAkisiHareketleri(db: Db, p: UretimAkisiPenceresi): Promise<SmartesAkisSatiri[]> {
  return db.sorgu<SmartesAkisSatiri>(
    `SELECT h.smartes_id::float8 AS "smartesId", h.sira, h.tur, h.durum, h.durus_eslenmemis AS "durusEslenmemis",
            h.aktivite_adi AS "aktiviteAdi", h.smartes_kullanici AS "smartesKullanici", h.kisi_id AS "kisiId",
            g.is_emri_id AS "isEmriId", d.is_emri_no AS "isEmriNo", d.makine_kodu AS "makineKodu", ${zamanMetni('h.an')} AS zaman,
            ${AKIS_IMLEC_ANI('h.an')} AS "imlecAni", ${KIMLIK} AS "imlecId"
       FROM smartes_hareket h
       JOIN smartes_is_emri_durumu d USING (smartes_id)
       LEFT JOIN LATERAL (SELECT x.is_emri_id FROM smartes_giden x WHERE x.smartes_is_emri_no = d.is_emri_no ORDER BY x.is_emri_id LIMIT 1) g ON true
      WHERE (h.durum <> 'yazildi' OR h.durus_eslenmemis) AND ${AKIS_KOLU('h.an', KIMLIK)}`,
    akisParametreleri(p),
  );
}
