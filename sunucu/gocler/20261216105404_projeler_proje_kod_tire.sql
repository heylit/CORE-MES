-- 4525 (PRJ-01 değişir): Logo proje kodları tire taşır ve CORE kodu Logo koduyla aynı kalmalıdır. Yalnız genişletme: eski desene uyan
-- her kod yenisine de uyar; satır değişmez.
ALTER TABLE projeler_proje
  DROP CONSTRAINT projeler_proje_kod_bicim,
  ADD CONSTRAINT projeler_proje_kod_bicim CHECK (kod ~ '^[A-Z0-9._-]{1,24}$');
