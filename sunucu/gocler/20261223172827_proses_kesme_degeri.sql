-- Kesme değerleri (4409, CAPP K5): atölyenin kaynağıyla yazdığı kesme hızı ve ilerleme; tablo boş başlar, sistem değer uydurmaz.
CREATE TABLE proses_kesme_degeri (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  malzeme_grubu text NOT NULL CONSTRAINT proses_kesme_degeri_malzeme CHECK (malzeme_grubu IN ('P', 'M', 'K', 'N', 'S', 'H')),
  takim_sinifi text NOT NULL CONSTRAINT proses_kesme_degeri_sinif CHECK (takim_sinifi IN ('matkap', 'rayba', 'freze', 'kesici-uc')),
  cap_alt numeric(7, 3),
  cap_ust numeric(7, 3),
  takim_malzemesi text NOT NULL CONSTRAINT proses_kesme_degeri_takim_malzemesi CHECK (
    takim_malzemesi IN ('hss', 'karbur', 'kaplamali-karbur', 'seramik', 'cbn', 'pcd')),
  isleme text NOT NULL CONSTRAINT proses_kesme_degeri_isleme CHECK (isleme IN ('ayrimsiz', 'kaba', 'finis')),
  vc numeric(5, 1) NOT NULL CONSTRAINT proses_kesme_degeri_vc CHECK (vc > 0 AND vc <= 5000),
  ilerleme numeric(6, 4) NOT NULL CONSTRAINT proses_kesme_degeri_ilerleme CHECK (ilerleme > 0 AND ilerleme <= 10),
  kaynak text NOT NULL CONSTRAINT proses_kesme_degeri_kaynak CHECK (length(btrim(kaynak)) BETWEEN 3 AND 120),
  aktif boolean NOT NULL DEFAULT true,
  surum int NOT NULL DEFAULT 1 CONSTRAINT proses_kesme_degeri_surum CHECK (surum > 0),
  olusturan_kisi_id int NOT NULL REFERENCES kisi,
  olusturma timestamptz NOT NULL DEFAULT now(),
  guncelleyen_kisi_id int NOT NULL REFERENCES kisi,
  guncelleme timestamptz NOT NULL DEFAULT now(),
  -- Kesici uçta çap parçanındır, aralık yazılmaz; ötekilerde iki uç da zorunlu. coalesce: boş uç karşılaştırmayı NULL yapıp kısıttan geçmesin.
  CONSTRAINT proses_kesme_degeri_cap CHECK (
    CASE WHEN takim_sinifi = 'kesici-uc' THEN cap_alt IS NULL AND cap_ust IS NULL ELSE coalesce(cap_alt > 0 AND cap_alt <= cap_ust, false) END)
);
-- Aynı kapsamda tek aktif satır; çapsız kesici uç satırları da eşit sayılır. Çakışan ama farklı aralık serbesttir.
CREATE UNIQUE INDEX proses_kesme_degeri_kapsam_tek ON proses_kesme_degeri (malzeme_grubu, takim_sinifi, cap_alt, cap_ust, takim_malzemesi, isleme)
  NULLS NOT DISTINCT WHERE aktif;
