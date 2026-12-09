-- 4248 E1: terminal herkesçe kullanılana kadar üretim web'den saatle girilir; giriş ve düzeltme bu deftere yazılır. Yalnız ekler.
-- Sayım, çalışma ve süre olağan komutlardan geçer (sayım kaynağı 'elle'); defter kimin neyi neden girdiğini tutar.
-- Düzeltme ayrı satırdır: düzeltilen girişi gösterir, nedeni zorunludur, yeni adetleri taşır. Defter değişmez, silinmez.
CREATE TABLE uretim_emirleri_elle_hareket (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uretim_emri_id int NOT NULL REFERENCES uretim_emri,
  is_emri_id int NOT NULL REFERENCES uretim_emirleri_is_emri,
  tur text NOT NULL CONSTRAINT uretim_emirleri_elle_hareket_tur CHECK (tur IN ('uretim', 'duzeltme')),
  baslangic timestamptz,
  bitis timestamptz,
  saglam_adet int NOT NULL CONSTRAINT uretim_emirleri_elle_hareket_saglam CHECK (saglam_adet >= 0),
  hurda_adet int NOT NULL CONSTRAINT uretim_emirleri_elle_hareket_hurda CHECK (hurda_adet >= 0),
  hurda_nedeni_id int REFERENCES hurda_nedeni,
  operator_id int NOT NULL REFERENCES kisi,
  makine_id int REFERENCES makine,
  neden text CONSTRAINT uretim_emirleri_elle_hareket_neden_dolu CHECK (neden IS NULL OR btrim(neden) <> ''),
  duzeltilen_id int REFERENCES uretim_emirleri_elle_hareket,
  giren_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uretim_emirleri_elle_hareket_uretim_saatli CHECK (tur <> 'uretim' OR (baslangic IS NOT NULL AND bitis IS NOT NULL AND baslangic < bitis AND duzeltilen_id IS NULL)),
  CONSTRAINT uretim_emirleri_elle_hareket_duzeltme_nedenli CHECK (tur <> 'duzeltme' OR (neden IS NOT NULL AND duzeltilen_id IS NOT NULL)),
  CONSTRAINT uretim_emirleri_elle_hareket_hurda_nedenli CHECK (hurda_adet = 0 OR hurda_nedeni_id IS NOT NULL),
  CONSTRAINT uretim_emirleri_elle_hareket_kendini_duzeltmez CHECK (duzeltilen_id IS DISTINCT FROM id)
);
CREATE INDEX uretim_emirleri_elle_hareket_emir_idx ON uretim_emirleri_elle_hareket (uretim_emri_id, id);
CREATE INDEX uretim_emirleri_elle_hareket_zaman_idx ON uretim_emirleri_elle_hareket (zaman, id);

CREATE TRIGGER uretim_emirleri_elle_hareket_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_elle_hareket
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_elle_hareket_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_elle_hareket
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
