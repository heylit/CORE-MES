-- 5526: muayene tanımı emre rotadan kopyalanır; sonradan rota ya da tip değişse de emir kendi kaydından okunur. Emirde tanım bütündür:
-- yeri ve yapanı birlikte doludur. Karar kişi, kuruluş, tarih ve not taşır; randevu ve geri alma ayrı tablodadır. Yalnız ekleme.
ALTER TABLE uretim_emirleri_is_emri
  ADD COLUMN muayene_yeri text CONSTRAINT uretim_emirleri_is_emri_muayene_yeri_degeri CHECK (muayene_yeri IN ('bizde', 'firmada')),
  ADD COLUMN muayene_yapan text CONSTRAINT uretim_emirleri_is_emri_muayene_yapan_degeri CHECK (muayene_yapan IN ('musteri', 'kurulus', 'kalite')),
  ADD COLUMN muayene_haber_gun int CONSTRAINT uretim_emirleri_is_emri_muayene_haber_gun_araligi CHECK (muayene_haber_gun BETWEEN 0 AND 60),
  ADD COLUMN muayene_belgeleri text[] CONSTRAINT uretim_emirleri_is_emri_muayene_belgeleri_sinirli
    CHECK (cardinality(muayene_belgeleri) <= 10 AND array_position(muayene_belgeleri, '') IS NULL AND array_position(muayene_belgeleri, NULL) IS NULL),
  ADD CONSTRAINT uretim_emirleri_is_emri_muayene_butun CHECK ((muayene_yeri IS NULL) = (muayene_yapan IS NULL)
    AND (muayene_yeri IS NOT NULL OR (muayene_haber_gun IS NULL AND muayene_belgeleri IS NULL))),
  ADD CONSTRAINT uretim_emirleri_is_emri_muayene_firmada_dista CHECK (muayene_yeri IS DISTINCT FROM 'firmada' OR kontrol_disi),
  ADD CONSTRAINT uretim_emirleri_is_emri_muayene_bizde_icte CHECK (muayene_yeri IS DISTINCT FROM 'bizde' OR NOT (kontrol_disi OR fason_firmasiz OR fason_firma_id IS NOT NULL));

ALTER TABLE uretim_emirleri_muayene_onayi
  -- Adımın kaçıncı kararı: belgeler karara bu numarayla bağlanır. Aynı numarayı iki karar alamaz.
  ADD COLUMN karar_no int CONSTRAINT uretim_emirleri_muayene_onayi_karar_no CHECK (karar_no > 0),
  ADD COLUMN muayene_eden text CONSTRAINT uretim_emirleri_muayene_onayi_muayene_eden CHECK (btrim(muayene_eden) <> '' AND length(muayene_eden) <= 120),
  ADD COLUMN kurulus text CONSTRAINT uretim_emirleri_muayene_onayi_kurulus CHECK (btrim(kurulus) <> '' AND length(kurulus) <= 120),
  ADD COLUMN muayene_tarihi date,
  ADD COLUMN aciklama text CONSTRAINT uretim_emirleri_muayene_onayi_aciklama CHECK (length(aciklama) <= 1000),
  -- Bizde ret edilen parçanın hatalı kaydı: kararı geri almak onu da kaldırır.
  ADD COLUMN hatali_kaydi_id int CONSTRAINT uretim_emirleri_muayene_onayi_hatali_kaydi REFERENCES uretim_emirleri_hatali_kaydi (id);
CREATE UNIQUE INDEX uretim_emirleri_muayene_onayi_karar_tek ON uretim_emirleri_muayene_onayi (is_emri_id, karar_no);

CREATE TABLE uretim_emirleri_muayene_geri_alma (
  onay_id int PRIMARY KEY CONSTRAINT uretim_emirleri_muayene_geri_alma_onay REFERENCES uretim_emirleri_muayene_onayi (id),
  neden text NOT NULL CONSTRAINT uretim_emirleri_muayene_geri_alma_neden CHECK (btrim(neden) <> '' AND length(neden) <= 500),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now()
);

-- Randevunun her değişikliği yeni satırdır; geçerli olan adımın son satırıdır, iptal de satırdır. Aynı anda değiştiren ikinci kişi sıra numarasında düşer.
CREATE TABLE uretim_emirleri_muayene_randevusu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  is_emri_id int NOT NULL CONSTRAINT uretim_emirleri_muayene_randevusu_is_emri REFERENCES uretim_emirleri_is_emri (id),
  sira int NOT NULL CONSTRAINT uretim_emirleri_muayene_randevusu_sira CHECK (sira > 0),
  hal text NOT NULL CONSTRAINT uretim_emirleri_muayene_randevusu_hal CHECK (hal IN ('acik', 'iptal', 'kapandi')),
  cagri date,
  an timestamptz,
  gelecek text CONSTRAINT uretim_emirleri_muayene_randevusu_gelecek CHECK (btrim(gelecek) <> '' AND length(gelecek) <= 200),
  aciklama text CONSTRAINT uretim_emirleri_muayene_randevusu_aciklama CHECK (length(aciklama) <= 500),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uretim_emirleri_muayene_randevusu_tek UNIQUE (is_emri_id, sira),
  CONSTRAINT uretim_emirleri_muayene_randevusu_dolu CHECK (hal <> 'acik' OR (an IS NOT NULL AND gelecek IS NOT NULL)),
  CONSTRAINT uretim_emirleri_muayene_randevusu_nedenli CHECK (hal <> 'iptal' OR btrim(coalesce(aciklama, '')) <> '')
);

CREATE TRIGGER uretim_emirleri_muayene_geri_alma_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_muayene_geri_alma
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_muayene_geri_alma_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_muayene_geri_alma
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_muayene_randevusu_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_muayene_randevusu
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_muayene_randevusu_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_muayene_randevusu
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
