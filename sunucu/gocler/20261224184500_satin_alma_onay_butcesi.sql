-- 4947 madde 22, dilim 6: bütçeden alım onayının dayanağı. Onaydan sonra eşleme, bütçe ya da fatura değişse de hangi kalana bakıldığı okunur.
CREATE TABLE satin_alma_onay_butcesi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  talep_id uuid NOT NULL CONSTRAINT satin_alma_onay_butcesi_talep REFERENCES satin_alma_talep (id),
  zaman timestamptz NOT NULL DEFAULT clock_timestamp(),
  kisi_id int NOT NULL CONSTRAINT satin_alma_onay_butcesi_kisi REFERENCES kisi (id),
  -- Vekaletle verilen kararda bütçe yetkisi vekaleti verenindir.
  vekalet_id int CONSTRAINT satin_alma_onay_butcesi_vekalet REFERENCES kisi_vekaleti (id),
  -- Onay: fiyat kararının onayı. Siparis: sipariş verme. Degisiklik: siparişi değiştirme. Iptal_donusu: iptali geri alma. Kayit: onaylı alımın birimi, kategorisi ya da kalemi.
  islem text NOT NULL CONSTRAINT satin_alma_onay_butcesi_islem CHECK (islem IN ('onay', 'siparis', 'degisiklik', 'iptal_donusu', 'kayit')),
  yil smallint NOT NULL,
  butce_surum_no smallint NOT NULL,
  -- Boş birim şirket geneli, boş kalem eşlenmemiş kategoridir.
  birim_no int,
  kalem text,
  durum text NOT NULL CONSTRAINT satin_alma_onay_butcesi_durum CHECK (durum IN ('sigiyor', 'asiyor', 'butcesiz', 'hesaplanamadi')),
  butce numeric(18, 2),
  kalan numeric(18, 2),
  artis numeric(18, 2),
  -- Kalan hesabına kuru bilinmediği için giremeyen satır sayısı.
  kursuz int NOT NULL CONSTRAINT satin_alma_onay_butcesi_kursuz CHECK (kursuz >= 0),
  CONSTRAINT satin_alma_onay_butcesi_tutar CHECK ((butce IS NULL) = (kalan IS NULL) AND (durum <> 'sigiyor' OR (butce IS NOT NULL AND artis IS NOT NULL AND artis <= kalan)))
);
CREATE INDEX satin_alma_onay_butcesi_talep_idx ON satin_alma_onay_butcesi (talep_id, id);
CREATE INDEX satin_alma_onay_butcesi_kisi_idx ON satin_alma_onay_butcesi (kisi_id);
CREATE INDEX satin_alma_onay_butcesi_vekalet_idx ON satin_alma_onay_butcesi (vekalet_id) WHERE vekalet_id IS NOT NULL;
CREATE TRIGGER satin_alma_onay_butcesi_yalniz_ekleme BEFORE UPDATE OR DELETE ON satin_alma_onay_butcesi FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER satin_alma_onay_butcesi_bosaltilmaz BEFORE TRUNCATE ON satin_alma_onay_butcesi FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
