-- STEP'ten cep ve kanal tanıma (4408, CAPP K4): özellik türleri genişler, satır değişmez. Eski modeller sürüm 1'dir ve arka planda yeniden okunur.
ALTER TABLE geometri_ozellik DROP CONSTRAINT geometri_ozellik_tur;
ALTER TABLE geometri_ozellik ADD CONSTRAINT geometri_ozellik_tur CHECK (
  tur IN ('delik', 'kademe', 'havsa', 'pah', 'radyus', 'cep', 'acik-cep', 'kanal', 'cevresel-kanal', 'basamak'));
-- Köşe radyüssüzse true ve yaricap_mm null: "keskin" ile "ölçülemedi" ayrı kalır.
ALTER TABLE geometri_ozellik ADD COLUMN keskin boolean
  CONSTRAINT geometri_ozellik_keskin CHECK (keskin IS NULL OR (tur IN ('cep', 'acik-cep', 'kanal') AND NOT (keskin AND yaricap_mm IS NOT NULL)));

ALTER TABLE geometri_analiz
  ADD COLUMN tanima_surumu int NOT NULL DEFAULT 1 CONSTRAINT geometri_analiz_tanima_surumu CHECK (tanima_surumu >= 1),
  -- Son denenen sürüm ve o sürümdeki deneme sayısı: okunamayan model her turda yeniden denenmez.
  ADD COLUMN tanima_denenen int CONSTRAINT geometri_analiz_tanima_denenen CHECK (tanima_denenen IS NULL OR tanima_denenen >= 1),
  ADD COLUMN tanima_deneme int NOT NULL DEFAULT 0 CONSTRAINT geometri_analiz_tanima_deneme CHECK (tanima_deneme >= 0);
