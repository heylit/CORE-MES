-- 5099: SmartES'te pasife alma ve silme de kişinin isteğidir ve gönderim işinde koşar. Yalnız ekler: var olan istekler 'gonder' olur.
-- Adım başına tek açık istek dizini gönderme, pasife alma ve silmenin aynı anda istenmesini önler.
ALTER TABLE smartes_istek
  ADD COLUMN islem text NOT NULL DEFAULT 'gonder' CONSTRAINT smartes_istek_islem CHECK (islem IN ('gonder', 'pasif', 'sil')),
  -- Kişinin gördüğü SmartES numarası; istek koşarken adım başka kayda bağlıysa işlem yapılmaz.
  ADD COLUMN smartes_is_emri_no text CONSTRAINT smartes_istek_no CHECK (btrim(smartes_is_emri_no) <> '' AND length(smartes_is_emri_no) <= 200),
  ADD COLUMN gerekce text CONSTRAINT smartes_istek_gerekce CHECK (btrim(gerekce) <> '' AND length(gerekce) <= 500),
  -- Silme çağrısı atılmadan önce yazılır: dolu ise çağrı yinelenmez, silinip silinmediği SmartES'ten okunur.
  ADD COLUMN basladi timestamptz,
  ADD COLUMN smartes_id bigint CONSTRAINT smartes_istek_smartes_id CHECK (smartes_id > 0);
ALTER TABLE smartes_istek
  ADD CONSTRAINT smartes_istek_hedefli CHECK ((islem = 'gonder') = (smartes_is_emri_no IS NULL)),
  ADD CONSTRAINT smartes_istek_gerekceli CHECK (islem <> 'sil' OR gerekce IS NOT NULL),
  ADD CONSTRAINT smartes_istek_basladi CHECK ((basladi IS NULL) = (smartes_id IS NULL) AND (basladi IS NULL OR islem = 'sil'));
