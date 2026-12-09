-- 4275: elle üretim girişinde saat isteğe bağlıdır ve reddedilen girişin değerleri ret izinde görünür. Yalnız sütun ekler ve kısıtı gevşetir;
-- veri dönüşmez, eski satırlar boş kalır.
ALTER TABLE uretim_emirleri_ret_kaydi ADD COLUMN girilen jsonb
  CONSTRAINT uretim_emirleri_ret_kaydi_girilen CHECK (jsonb_typeof(girilen) = 'object' AND length(girilen::text) <= 400);

-- Yalnız tarihli girdi gün sütunundadır (saatli olan baslangic/bitis'te); kayit_ani sayımın yazıldığı an, one_cekilen öne çekilen eski başlama.
ALTER TABLE uretim_emirleri_elle_hareket
  ADD COLUMN baslangic_gun date,
  ADD COLUMN bitis_gun date,
  ADD COLUMN kayit_ani timestamptz,
  ADD COLUMN one_cekilen timestamptz;
ALTER TABLE uretim_emirleri_elle_hareket DROP CONSTRAINT uretim_emirleri_elle_hareket_uretim_saatli;
ALTER TABLE uretim_emirleri_elle_hareket ADD CONSTRAINT uretim_emirleri_elle_hareket_uretim_sirali CHECK (tur <> 'uretim' OR (
  duzeltilen_id IS NULL
  AND (baslangic IS NULL OR bitis IS NULL OR baslangic < bitis)
  AND (baslangic IS NULL OR baslangic_gun IS NULL)
  AND (bitis IS NULL OR bitis_gun IS NULL)));
