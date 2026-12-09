-- 4272 (karar 07.12 madde 1, 2, 4): "Sıradaki işe hazırlan" penceresindeki operatör hazırlığı veridir. Liste istasyon türüne göredir (tür için açık
-- madde yoksa genel liste); işaretler iş emri düzeyinde sunucuda olay kaydıdır. Planlama hazırlık maddelerine bağlanmaz, başlatmayı durdurmaz.
-- İki tablo da yeni ve boştur; tohum bugünkü dört sabit maddedir (adları on izlemedeki gibi). Tarayıcıdaki eski işaretler taşınmaz (yalnız bellekteydi).
CREATE TABLE arkon_operator_hazirlik_maddesi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ad text NOT NULL CONSTRAINT arkon_operator_hazirlik_maddesi_ad CHECK (btrim(ad) = ad AND length(ad) BETWEEN 1 AND 60),
  aciklama text CONSTRAINT arkon_operator_hazirlik_maddesi_aciklama CHECK (aciklama IS NULL OR (btrim(aciklama) = aciklama AND length(aciklama) BETWEEN 1 AND 120)),
  simge text NOT NULL CONSTRAINT arkon_operator_hazirlik_maddesi_simge CHECK (simge ~ '^[a-z0-9-]{1,40}$'),
  sira int NOT NULL CONSTRAINT arkon_operator_hazirlik_maddesi_sira CHECK (sira BETWEEN 0 AND 10000),
  acik boolean NOT NULL DEFAULT true,
  -- NULL: genel liste. Türler Arkon paket türüdür (arkon/kurallar.ts paketTuru).
  istasyon_turu text CONSTRAINT arkon_operator_hazirlik_maddesi_tur
    CHECK (istasyon_turu IS NULL OR istasyon_turu IN ('cnc', 'depo', 'mark', 'boya', 'montaj', 'tesviye', 'kalite')),
  surum int NOT NULL DEFAULT 1,
  degistiren_id int REFERENCES kisi (id),
  degisti timestamptz NOT NULL DEFAULT now(),
  -- Risk 1: aynı listede aynı ad iki kez olmaz (tohum yeniden koşsa da çoğalmaz).
  CONSTRAINT arkon_operator_hazirlik_maddesi_tekil UNIQUE NULLS NOT DISTINCT (istasyon_turu, ad)
);

-- Madde silinmez, kapatılır: geçmiş işaretler maddeye bağlıdır. Anlamı değişecek madde kapatılıp yenisi açılır (Risk 5).
CREATE FUNCTION arkon_operator_hazirlik_maddesi_silinmez() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION USING ERRCODE = 'check_violation', CONSTRAINT = 'arkon_operator_hazirlik_maddesi_silinmez',
    MESSAGE = 'Operatör hazırlık maddesi silinmez; kapatılır.';
END $$;
CREATE TRIGGER arkon_operator_hazirlik_maddesi_silinmez BEFORE DELETE ON arkon_operator_hazirlik_maddesi
  FOR EACH ROW EXECUTE FUNCTION arkon_operator_hazirlik_maddesi_silinmez();
CREATE TRIGGER arkon_operator_hazirlik_maddesi_bosaltilmaz BEFORE TRUNCATE ON arkon_operator_hazirlik_maddesi
  FOR EACH STATEMENT EXECUTE FUNCTION arkon_operator_hazirlik_maddesi_silinmez();

INSERT INTO arkon_operator_hazirlik_maddesi (ad, aciklama, simge, sira) VALUES
  ('Malzeme makine yanında', 'Ham madde ve kasa', 'truck', 10),
  ('Takımlar ve ofsetler', 'Takım listesi ve ofsetler', 'tool', 20),
  ('Program makineye yüklendi', 'Program no iş paketi ile aynı', 'cpu', 30),
  ('Resim incelendi', 'Revizyon ve kritik ölçüler', 'ruler', 40);

-- Hâl maddenin son olayıdır. Yabancı anahtar iş emrine BİLİNÇLİ YOK (arkon_hazirlik_maddesi ile aynı gerekçe: TMI komutlarının FOR UPDATE
-- kilidiyle çakışır); iş emrinin varlığı ve terminalde görünürlüğü serviste denetlenir.
CREATE TABLE arkon_operator_hazirlik_olayi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  is_emri_id int NOT NULL CONSTRAINT arkon_operator_hazirlik_olayi_is_emri CHECK (is_emri_id > 0),
  madde_id int NOT NULL REFERENCES arkon_operator_hazirlik_maddesi (id),
  olay text NOT NULL CONSTRAINT arkon_operator_hazirlik_olayi_olay CHECK (olay IN ('isaretle', 'kaldir')),
  kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX arkon_operator_hazirlik_olayi_is_emri_idx ON arkon_operator_hazirlik_olayi (is_emri_id, madde_id, id);
CREATE TRIGGER arkon_operator_hazirlik_olayi_degismez BEFORE UPDATE OR DELETE ON arkon_operator_hazirlik_olayi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER arkon_operator_hazirlik_olayi_bosaltilmaz BEFORE TRUNCATE ON arkon_operator_hazirlik_olayi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
