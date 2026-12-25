-- 5044: teklif kaleminde yazılan açıklama ve müşterinin parça kodu. Yalnız ekleme, boş olabilir: eski kalemler null kalır.
-- Sınırlar, ikisi birlikte sipariş kaleminin açıklamasına (500) sığsın diyedir.
ALTER TABLE siparisler_teklif_satiri
  ADD COLUMN aciklama text
    CONSTRAINT siparisler_teklif_satiri_aciklama CHECK (btrim(aciklama) = aciklama AND length(aciklama) BETWEEN 1 AND 400),
  ADD COLUMN musteri_kodu text
    CONSTRAINT siparisler_teklif_satiri_musteri_kodu CHECK (btrim(musteri_kodu) = musteri_kodu AND length(musteri_kodu) BETWEEN 1 AND 60);
