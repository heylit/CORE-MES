-- 4189: dosyanın belge türü ve alanlarının son değişikliği (kim, ne zaman) klasör geçmişinde görünsün (4179 Risk N2).
-- Yalnız ekler: boş olabilen iki sütun; var olan satır değişmez. Arşiv ve yetki izinde olduğu gibi yalnız son değişiklik tutulur.
ALTER TABLE ortak_dosyalar_dosya
  ADD COLUMN bilgi_degistiren_kisi_id int CONSTRAINT ortak_dosyalar_dosya_bilgi_degistiren_fk REFERENCES kisi,
  ADD COLUMN bilgi_degisme_zamani timestamptz,
  ADD CONSTRAINT ortak_dosyalar_dosya_bilgi_izi CHECK ((bilgi_degistiren_kisi_id IS NULL) = (bilgi_degisme_zamani IS NULL));
