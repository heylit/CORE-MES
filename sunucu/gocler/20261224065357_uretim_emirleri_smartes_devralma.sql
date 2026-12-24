-- 4850: SmartES emrinin CORE'a devralınması ve sayım seçiminin değişmesi iz bırakır; durdurulan SmartES çalışmasını sonradan hangi kanalın
-- sürdürdüğü bir kez yazılır. Yalnız yeni tablolar: var olan satır değişmez.
CREATE TABLE uretim_emirleri_smartes_yonetim_kaydi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uretim_emri_id int NOT NULL REFERENCES uretim_emri (id),
  tur text NOT NULL CONSTRAINT uretim_emirleri_smartes_yonetim_kaydi_tur CHECK (tur IN ('devral', 'sayim')),
  sayim text NOT NULL CONSTRAINT uretim_emirleri_smartes_yonetim_kaydi_sayim CHECK (sayim IN ('durdur', 'al')),
  -- Devralırken adetler için verilen tek cevap.
  adet text CONSTRAINT uretim_emirleri_smartes_yonetim_kaydi_adet CHECK (adet IN ('kalsin', 'getir')),
  gerekce text NOT NULL CONSTRAINT uretim_emirleri_smartes_yonetim_kaydi_gerekce CHECK (btrim(gerekce) <> '' AND length(gerekce) <= 200),
  kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL,
  -- Kapanan yazılmamış SmartES kayıtları: sayım ve fire satırı, hareket.
  kapanan_sayim int NOT NULL CONSTRAINT uretim_emirleri_smartes_yonetim_kaydi_kapanan_sayim CHECK (kapanan_sayim >= 0),
  kapanan_hareket int NOT NULL CONSTRAINT uretim_emirleri_smartes_yonetim_kaydi_kapanan_hareket CHECK (kapanan_hareket >= 0),
  CONSTRAINT uretim_emirleri_smartes_yonetim_kaydi_adet_devralmada CHECK ((tur = 'devral') = (adet IS NOT NULL))
);
CREATE INDEX uretim_emirleri_smartes_yonetim_kaydi_emir ON uretim_emirleri_smartes_yonetim_kaydi (uretim_emri_id, id);
CREATE UNIQUE INDEX uretim_emirleri_smartes_yonetim_kaydi_tek_devir ON uretim_emirleri_smartes_yonetim_kaydi (uretim_emri_id) WHERE tur = 'devral';

-- Kayıt anında adımın adetleri; yalnız SmartES satırına bağlı adımlar.
CREATE TABLE uretim_emirleri_smartes_yonetim_adimi (
  kayit_id int NOT NULL REFERENCES uretim_emirleri_smartes_yonetim_kaydi (id),
  is_emri_id int NOT NULL REFERENCES uretim_emirleri_is_emri (id),
  -- SmartES adedi okunmamışsa boş.
  smartes_adet int,
  core_adet int NOT NULL,
  eklenen int NOT NULL CONSTRAINT uretim_emirleri_smartes_yonetim_adimi_eklenen CHECK (eklenen >= 0),
  kapanan int NOT NULL,
  kapanan_fire int NOT NULL,
  durduruldu boolean NOT NULL,
  -- "SmartES adedine getir" seçilmişken adımın neden CORE adedinde kaldığı.
  kalma_nedeni text CONSTRAINT uretim_emirleri_smartes_yonetim_adimi_kalma_nedeni CHECK (btrim(kalma_nedeni) <> '' AND length(kalma_nedeni) <= 500),
  PRIMARY KEY (kayit_id, is_emri_id)
);

-- Durdurulan SmartES çalışması. Başlatma kaydına bağlıdır: adım bitip yeniden başlarsa etkisi kalmaz.
CREATE TABLE uretim_emirleri_calisma_devri (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kayit_id int NOT NULL REFERENCES uretim_emirleri_smartes_yonetim_kaydi (id),
  baslat_kaydi_id int NOT NULL REFERENCES uretim_kaydi (id),
  zaman timestamptz NOT NULL,
  CONSTRAINT uretim_emirleri_calisma_devri_tek UNIQUE (kayit_id, baslat_kaydi_id)
);
CREATE INDEX uretim_emirleri_calisma_devri_baslat ON uretim_emirleri_calisma_devri (baslat_kaydi_id, id);
-- Devirden sonra çalışmaya ilk yazan kanal; ikinci sahip yazılamaz.
CREATE TABLE uretim_emirleri_calisma_devri_sahibi (
  devir_id int PRIMARY KEY REFERENCES uretim_emirleri_calisma_devri (id),
  kaynak text NOT NULL CONSTRAINT uretim_emirleri_calisma_devri_sahibi_kaynak CHECK (kaynak IN ('terminal', 'smartes', 'elle')),
  kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL
);

CREATE TRIGGER uretim_emirleri_smartes_yonetim_kaydi_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_smartes_yonetim_kaydi FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_smartes_yonetim_kaydi_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_smartes_yonetim_kaydi FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_smartes_yonetim_adimi_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_smartes_yonetim_adimi FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_smartes_yonetim_adimi_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_smartes_yonetim_adimi FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_calisma_devri_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_calisma_devri FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_calisma_devri_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_calisma_devri FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_calisma_devri_sahibi_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_calisma_devri_sahibi FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_calisma_devri_sahibi_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_calisma_devri_sahibi FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
