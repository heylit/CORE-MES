-- 4584: SmartES satırının proje kodu (PROJECT_ID, ProjectList'ten çözülür); alımda CORE projesiyle eşlenir. Boş: projesiz ya da çözülemedi.
ALTER TABLE smartes_is_emri ADD COLUMN proje text CONSTRAINT smartes_is_emri_proje_uzunluk CHECK (proje IS NULL OR length(proje) BETWEEN 1 AND 50);
