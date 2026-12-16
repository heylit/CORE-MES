-- 4530 a: kartın SmartES stok kodu; SmartES'ten gelen kayıt tek karta eşlensin (etkin kartlarda tekil, pasif/iptal kartta kalan kod engel değil).
ALTER TABLE malzeme_katalog_karti ADD COLUMN smartes_kodu text
  CONSTRAINT malzeme_katalog_karti_smartes_kodu_bicim CHECK (smartes_kodu IS NULL OR (btrim(smartes_kodu) = smartes_kodu AND smartes_kodu <> '' AND length(smartes_kodu) <= 64));
CREATE UNIQUE INDEX malzeme_katalog_karti_smartes_kodu_tek ON malzeme_katalog_karti (upper(smartes_kodu))
  WHERE smartes_kodu IS NOT NULL AND onay_durumu IN ('taslak', 'onayda', 'aktif');
