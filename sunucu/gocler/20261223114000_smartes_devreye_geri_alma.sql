-- 4760 D3a: devreye alma bütün olarak geri alınır; alma kaydı ve satırları değişmez, geri alma kendi satırıdır (kim, ne zaman, gerekçe).
CREATE TABLE smartes_devreye_alma_geri_alma (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  devreye_alma_id int NOT NULL CONSTRAINT smartes_devreye_alma_geri_alma_tek UNIQUE REFERENCES smartes_devreye_alma (id),
  geri_alan_kisi_id int NOT NULL REFERENCES kisi (id),
  gerekce text NOT NULL CONSTRAINT smartes_devreye_alma_geri_alma_gerekce CHECK (btrim(gerekce) <> '' AND length(gerekce) <= 200),
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER smartes_devreye_alma_geri_alma_degismez BEFORE UPDATE OR DELETE ON smartes_devreye_alma_geri_alma FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER smartes_devreye_alma_geri_alma_bosaltilmaz BEFORE TRUNCATE ON smartes_devreye_alma_geri_alma FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Bitmiş parça sorusunun cevabı; bitmiş parça satırı yazılmadıysa boş. bitmis_soruldu: bu soru gelmeden önce yazılmış kayıtta false, liste
-- o emri bitmiş parçası için yeniden gösterir.
ALTER TABLE smartes_devreye_alma ADD COLUMN bitmis_karari text CONSTRAINT smartes_devreye_alma_bitmis_karari CHECK (bitmis_karari IN ('gir', 'girme'));
ALTER TABLE smartes_devreye_alma ADD COLUMN bitmis_soruldu boolean NOT NULL DEFAULT false;

-- bitmis: karara bağlanan bitmiş parça; konum yalnız depoya girende doludur.
ALTER TABLE smartes_devreye_alma_satiri ADD COLUMN konum_id int REFERENCES stok_konum (id);
ALTER TABLE smartes_devreye_alma_satiri DROP CONSTRAINT smartes_devreye_alma_satiri_tur;
ALTER TABLE smartes_devreye_alma_satiri ADD CONSTRAINT smartes_devreye_alma_satiri_tur CHECK (tur IN ('fark', 'girdi', 'eksik', 'fazla', 'bitmis'));
ALTER TABLE smartes_devreye_alma_satiri ADD CONSTRAINT smartes_devreye_alma_satiri_konum CHECK (konum_id IS NULL OR tur = 'bitmis');
CREATE INDEX smartes_devreye_alma_satiri_bitmis_idx ON smartes_devreye_alma_satiri (is_emri_id) WHERE tur = 'bitmis';
