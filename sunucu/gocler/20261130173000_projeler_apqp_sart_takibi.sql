-- 4025 (kullanıcı kartı 30.11): şartlı kapı geçişinin şartları takip edilen iş olur: kapanır, gerekçeyle geri açılır, iz kalır.
-- Yalnız ekler: var olan şartlar "acik" ve kapanış sütunları boş kalır; var olan kapı kararları "açık şartla geçilmedi" sayılır.

ALTER TABLE projeler_apqp_kapi_sarti
  ADD COLUMN durum text NOT NULL DEFAULT 'acik' CONSTRAINT projeler_apqp_kapi_sarti_durum CHECK (durum IN ('acik', 'tamam')),
  ADD COLUMN kapatan_id int CONSTRAINT projeler_apqp_kapi_sarti_kapatan REFERENCES kisi (id),
  ADD COLUMN kapanis_an timestamptz,
  ADD COLUMN kapanis_aciklama text CONSTRAINT projeler_apqp_kapi_sarti_kapanis_bicim
    CHECK (btrim(kapanis_aciklama) = kapanis_aciklama AND length(kapanis_aciklama) BETWEEN 1 AND 500),
  -- Kapanmış şartın kapatanı ve anı vardır; açık şartta ikisi de ve açıklama boştur.
  ADD CONSTRAINT projeler_apqp_kapi_sarti_kapanis_butun CHECK (
    (durum = 'tamam') = (kapatan_id IS NOT NULL) AND (kapatan_id IS NULL) = (kapanis_an IS NULL)
    AND (durum = 'tamam' OR kapanis_aciklama IS NULL)
  );
CREATE INDEX projeler_apqp_kapi_sarti_kapatan_idx ON projeler_apqp_kapi_sarti (kapatan_id);
CREATE INDEX projeler_apqp_kapi_sarti_acik_idx ON projeler_apqp_kapi_sarti (sorumlu_id, son_gun) WHERE durum = 'acik';

-- Şartın kendisi (metin, sorumlu, son gün, kapı) kararla yazılır ve değişmez; yalnız kapanış durumu değişir. Silme yine reddedilir.
CREATE FUNCTION projeler_apqp_kapi_sarti_degismez() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.id <> OLD.id OR NEW.kapi_id <> OLD.kapi_id OR NEW.sira <> OLD.sira OR NEW.metin <> OLD.metin
     OR NEW.sorumlu_id <> OLD.sorumlu_id OR NEW.son_gun <> OLD.son_gun THEN
    RAISE EXCEPTION '% tablosunda yalnız kapanış durumu değişir', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER projeler_apqp_kapi_sarti_degismez ON projeler_apqp_kapi_sarti;
CREATE TRIGGER projeler_apqp_kapi_sarti_degismez BEFORE UPDATE OR DELETE ON projeler_apqp_kapi_sarti
  FOR EACH ROW EXECUTE FUNCTION projeler_apqp_kapi_sarti_degismez();

-- Kapatma ve geri açma defteri: geri açma gerekçesi ve önceki kapanış burada kalır (şart satırı yalnız son durumu taşır).
CREATE TABLE projeler_apqp_kapi_sarti_hareketi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sart_id int NOT NULL CONSTRAINT projeler_apqp_kapi_sarti_hareketi_sart REFERENCES projeler_apqp_kapi_sarti (id),
  eylem text NOT NULL CONSTRAINT projeler_apqp_kapi_sarti_hareketi_eylem CHECK (eylem IN ('kapat', 'geri-ac')),
  aciklama text CONSTRAINT projeler_apqp_kapi_sarti_hareketi_aciklama_bicim
    CHECK (btrim(aciklama) = aciklama AND length(aciklama) BETWEEN 1 AND 500),
  kisi_id int NOT NULL CONSTRAINT projeler_apqp_kapi_sarti_hareketi_kisi REFERENCES kisi (id),
  an timestamptz NOT NULL DEFAULT now(),
  -- Geri açma gerekçesiz olmaz.
  CONSTRAINT projeler_apqp_kapi_sarti_hareketi_gerekce CHECK (eylem = 'kapat' OR aciklama IS NOT NULL)
);
CREATE INDEX projeler_apqp_kapi_sarti_hareketi_sart_idx ON projeler_apqp_kapi_sarti_hareketi (sart_id, id);
CREATE INDEX projeler_apqp_kapi_sarti_hareketi_kisi_idx ON projeler_apqp_kapi_sarti_hareketi (kisi_id);
CREATE TRIGGER projeler_apqp_kapi_sarti_hareketi_degismez BEFORE UPDATE OR DELETE ON projeler_apqp_kapi_sarti_hareketi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER projeler_apqp_kapi_sarti_hareketi_bosaltilmaz BEFORE TRUNCATE ON projeler_apqp_kapi_sarti_hareketi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Önceki kapılarda açık şart varken verilen geç/şartlı karar, karar verenin onayıyla kaydedilir ve işaretlenir (uyarı, engel değil).
ALTER TABLE projeler_apqp_kapi
  ADD COLUMN acik_sartla_gecildi boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT projeler_apqp_kapi_acik_sart_gecis CHECK (NOT acik_sartla_gecildi OR karar <> 'dur');
