-- 5526: firmadaki muayenede ret edilen parça hasarlıdan ayrı döner; uygunsuzluğu "kullan" diye kapanan ret adedi muayenenin sağlamına eklenir.
-- Yalnız ekleme: eski dönüşte ret_adet boştur.
ALTER TABLE uretim_emirleri_fason_hareketi
  ADD COLUMN ret_adet int CONSTRAINT uretim_emirleri_fason_hareketi_ret_adet CHECK (ret_adet IS NULL OR (yon = 'donus' AND ret_adet BETWEEN 0 AND adet));

CREATE TABLE uretim_emirleri_muayene_serbest (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  onay_id int NOT NULL CONSTRAINT uretim_emirleri_muayene_serbest_onay REFERENCES uretim_emirleri_muayene_onayi (id),
  -- kabul: ikinci muayene istemez; yeniden: firmada yeniden işlenen parça yeniden muayene edilir.
  tur text NOT NULL CONSTRAINT uretim_emirleri_muayene_serbest_tur CHECK (tur IN ('kabul', 'yeniden')),
  adet int NOT NULL CONSTRAINT uretim_emirleri_muayene_serbest_adet CHECK (adet > 0),
  -- Karar anında firmada duran bölüm; kalanı dönmüştür.
  firmada int NOT NULL CONSTRAINT uretim_emirleri_muayene_serbest_firmada CHECK (firmada BETWEEN 0 AND adet),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uretim_emirleri_muayene_serbest_yeniden_firmada CHECK (tur = 'kabul' OR firmada = adet)
);
CREATE INDEX uretim_emirleri_muayene_serbest_onay_dizini ON uretim_emirleri_muayene_serbest (onay_id);
CREATE TRIGGER uretim_emirleri_muayene_serbest_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_muayene_serbest
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_muayene_serbest_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_muayene_serbest
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
