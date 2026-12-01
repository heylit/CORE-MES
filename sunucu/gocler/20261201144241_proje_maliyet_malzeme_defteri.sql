-- 4116: bitmiş üretim emrinin malzeme maliyeti dondurulur; kg ya da talaş fiyatı sonradan değişse de eski projenin planı ve sapması değişmez.
CREATE TABLE proje_maliyet_malzeme_defteri (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proje_id int NOT NULL CONSTRAINT proje_maliyet_malzeme_defteri_proje REFERENCES projeler_proje (id),
  uretim_emri_id int NOT NULL CONSTRAINT proje_maliyet_malzeme_defteri_emir REFERENCES uretim_emri (id),
  -- Yalnız malzeme kalemi: TRY tutar (KDV hariç, talaş düşülmüş); null bilinmiyor demektir.
  plan jsonb NOT NULL CONSTRAINT proje_maliyet_malzeme_defteri_plan_nesne CHECK (jsonb_typeof(plan) = 'object'),
  gercek jsonb NOT NULL CONSTRAINT proje_maliyet_malzeme_defteri_gercek_nesne CHECK (jsonb_typeof(gercek) = 'object'),
  adet int NOT NULL CONSTRAINT proje_maliyet_malzeme_defteri_adet_pozitif CHECK (adet > 0),
  saglam int CONSTRAINT proje_maliyet_malzeme_defteri_saglam_negatif_degil CHECK (saglam >= 0),
  dondurma timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT proje_maliyet_malzeme_defteri_emir_tekil UNIQUE (uretim_emri_id)
);
CREATE INDEX proje_maliyet_malzeme_defteri_proje_idx ON proje_maliyet_malzeme_defteri (proje_id);

CREATE TRIGGER proje_maliyet_malzeme_defteri_degismez BEFORE UPDATE OR DELETE ON proje_maliyet_malzeme_defteri
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER proje_maliyet_malzeme_defteri_bosaltilmaz BEFORE TRUNCATE ON proje_maliyet_malzeme_defteri
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
