import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// 4248 G4: Üretim akışının SmartES satırları: CORE'a yazılmamış ya da duruş nedeni eşlenmeden yazılmış hareketler. Yazılan hareket akışta
// zaten Üretim satırıdır; burada yalnız kişinin bakması gerekenler. Hata metni dönmez: CORE komutunun ham iletisidir (kısıt ve tablo adı
// taşıyabilir); akış sabit metin gösterir (Risk G4 madde 1). İş emri SmartES numarasından giden kutusuyla bulunur (bulunamazsa boş).
export interface SmartesAkisSatiri {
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

export function uretimAkisiHareketleri(db: Db, bas: string, sinir: number): Promise<SmartesAkisSatiri[]> {
  return db.sorgu<SmartesAkisSatiri>(
    `SELECT h.smartes_id::float8 AS "smartesId", h.sira, h.tur, h.durum, h.durus_eslenmemis AS "durusEslenmemis",
            h.aktivite_adi AS "aktiviteAdi", h.smartes_kullanici AS "smartesKullanici", h.kisi_id AS "kisiId",
            g.is_emri_id AS "isEmriId", d.is_emri_no AS "isEmriNo", d.makine_kodu AS "makineKodu", ${zamanMetni('h.an')} AS zaman
       FROM smartes_hareket h
       JOIN smartes_is_emri_durumu d USING (smartes_id)
       LEFT JOIN LATERAL (SELECT x.is_emri_id FROM smartes_giden x WHERE x.smartes_is_emri_no = d.is_emri_no ORDER BY x.is_emri_id LIMIT 1) g ON true
      WHERE (h.durum <> 'yazildi' OR h.durus_eslenmemis) AND h.an >= $1::timestamptz
      ORDER BY h.an DESC, h.smartes_id DESC, h.sira DESC
      LIMIT $2`,
    [bas, sinir],
  );
}
