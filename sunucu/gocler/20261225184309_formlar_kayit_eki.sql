-- 4886 D2b: doldurulan forma eklenen ve silinen dosyanın geçmişi. İçerik ve bağ `dosya` modülündedir (ADR 0009); silinen dosyanın
-- bağı kalmadığı için adı ve alanı olayda durur. Yalnız ekler: eski olaylarda yeni sütunlar boştur.
ALTER TABLE formlar_kayit_olayi
  ADD COLUMN ek_oge text CONSTRAINT formlar_kayit_olayi_ek_oge CHECK (char_length(ek_oge) BETWEEN 1 AND 40),
  ADD COLUMN ek_ad text CONSTRAINT formlar_kayit_olayi_ek_ad CHECK (char_length(btrim(ek_ad)) BETWEEN 1 AND 120),
  DROP CONSTRAINT formlar_kayit_olayi_olay,
  ADD CONSTRAINT formlar_kayit_olayi_olay CHECK (olay IN ('olusturdu', 'kaydetti', 'onaya-gonderdi', 'geri-gonderdi', 'onayladi', 'ek-ekledi', 'ek-sildi')),
  ADD CONSTRAINT formlar_kayit_olayi_ek_butun CHECK (
    (olay IN ('ek-ekledi', 'ek-sildi')) = (ek_oge IS NOT NULL) AND (ek_oge IS NULL) = (ek_ad IS NULL)
  );
