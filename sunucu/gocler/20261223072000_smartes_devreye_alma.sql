-- 4760 D2: SmartES'te ilerlemiş emrin CORE'a eşitlenmesinin kaydı: kim, ne zaman, hangi gerekçeyle, ne yazdı. Kayıt yalnız eklenir; karara
-- bağlanan hammadde adedi (düşülen de, "düşme" denen de) sonraki önizlemede yeniden önerilmesin diye buradan okunur.
CREATE TABLE smartes_devreye_alma (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uretim_emri_id int NOT NULL REFERENCES uretim_emri (id),
  yazan_kisi_id int NOT NULL REFERENCES kisi (id),
  gerekce text NOT NULL CONSTRAINT smartes_devreye_alma_gerekce CHECK (btrim(gerekce) <> '' AND length(gerekce) <= 200),
  -- Hammadde sorusunun cevabı; hammadde satırı seçilmediyse boş.
  hammadde text CONSTRAINT smartes_devreye_alma_hammadde CHECK (hammadde IN ('dus', 'dusme')),
  -- Yazılırken seçilmemiş ya da azaltılmış öneri kaldı mı ve emrin o andaki geçmiş adedi: liste, hesabı kurmadan emrin yeniden bakılmaya
  -- değer olup olmadığını bunlardan bilir.
  kalan boolean NOT NULL,
  gecmis_adet int NOT NULL,
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX smartes_devreye_alma_emir_idx ON smartes_devreye_alma (uretim_emri_id, id);

CREATE TABLE smartes_devreye_alma_satiri (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  devreye_alma_id int NOT NULL REFERENCES smartes_devreye_alma (id),
  -- fark: sayım farkı; girdi: geçmiş adedin hammaddesi; eksik: stoğa giren ara parça; fazla: stoktan düşen ara parça.
  tur text NOT NULL CONSTRAINT smartes_devreye_alma_satiri_tur CHECK (tur IN ('fark', 'girdi', 'eksik', 'fazla')),
  is_emri_id int NOT NULL REFERENCES uretim_emirleri_is_emri (id),
  malzeme_id int REFERENCES malzeme_katalog_karti (no),
  -- Ara parçayı çıkaran adım; birleşmede aynı adımın önünde dal başına bir satır olur.
  onceki_op_no int,
  adet int NOT NULL CONSTRAINT smartes_devreye_alma_satiri_adet CHECK (adet > 0),
  -- Hesabın önerdiği adet; hesaplanamayan (elle girilen) satırda boş.
  onerilen int CONSTRAINT smartes_devreye_alma_satiri_onerilen CHECK (onerilen > 0),
  miktar numeric(14, 3) CONSTRAINT smartes_devreye_alma_satiri_miktar CHECK (miktar >= 0),
  CONSTRAINT smartes_devreye_alma_satiri_malzeme CHECK ((tur = 'fark') = (malzeme_id IS NULL) AND (tur = 'fark') = (miktar IS NULL)),
  CONSTRAINT smartes_devreye_alma_satiri_oncul CHECK ((tur IN ('eksik', 'fazla')) = (onceki_op_no IS NOT NULL)),
  CONSTRAINT smartes_devreye_alma_satiri_tek UNIQUE NULLS NOT DISTINCT (devreye_alma_id, tur, is_emri_id, malzeme_id, onceki_op_no)
);
CREATE INDEX smartes_devreye_alma_satiri_adim_idx ON smartes_devreye_alma_satiri (is_emri_id) WHERE tur = 'girdi';

CREATE TRIGGER smartes_devreye_alma_degismez BEFORE UPDATE OR DELETE ON smartes_devreye_alma FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER smartes_devreye_alma_bosaltilmaz BEFORE TRUNCATE ON smartes_devreye_alma FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER smartes_devreye_alma_satiri_degismez BEFORE UPDATE OR DELETE ON smartes_devreye_alma_satiri FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER smartes_devreye_alma_satiri_bosaltilmaz BEFORE TRUNCATE ON smartes_devreye_alma_satiri FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
