-- 4877: majör ve kritik hatalı parçanın kararını kurul imzalar. Yalnız ekleme: iki yeni tablo. Var olan hatalı kayda kurul uydurulmaz.
CREATE TABLE kalite_merkezi_kurul (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hatali_kaydi_id int NOT NULL CONSTRAINT kalite_merkezi_kurul_hatali_kaydi REFERENCES uretim_emirleri_hatali_kaydi (id),
  ciddiyet text NOT NULL CONSTRAINT kalite_merkezi_kurul_ciddiyet_degeri CHECK (ciddiyet IN ('Majör', 'Kritik')),
  karar text NOT NULL CONSTRAINT kalite_merkezi_kurul_karar_degeri CHECK (karar IN ('rework', 'hurda', 'red', 'kabul', 'sartli_kabul')),
  karar_notu text CONSTRAINT kalite_merkezi_kurul_not_bicimi CHECK (karar_notu IS NULL OR (btrim(karar_notu) <> '' AND char_length(karar_notu) <= 500)),
  ncr_kimlik text NOT NULL,
  ncr_no text,
  -- Karar yazılırken okunan ayar; ayar sonradan değişse de açık kurul bununla biter.
  kip text NOT NULL CONSTRAINT kalite_merkezi_kurul_kip_degeri CHECK (kip IN ('durdur', 'uyar', 'gec')),
  yazan_kisi_id int NOT NULL REFERENCES kisi,
  yazildi timestamptz NOT NULL DEFAULT now(),
  hal text NOT NULL DEFAULT 'bekliyor' CONSTRAINT kalite_merkezi_kurul_hal_degeri CHECK (hal IN ('bekliyor', 'onaylandi', 'reddedildi', 'geri_cekildi')),
  kapandi timestamptz,
  kapatan_kisi_id int REFERENCES kisi,
  kapanis_gerekcesi text,
  -- Geç kipinde reddedilen karar uygulanmıştır; onaylayan birim gerekçeyle kabul edince ret çözülür.
  kabul_zamani timestamptz,
  kabul_kisi_id int REFERENCES kisi,
  kabul_gerekcesi text,
  CONSTRAINT kalite_merkezi_kurul_kapanis CHECK (
    CASE WHEN hal = 'bekliyor' THEN num_nonnulls(kapandi, kapatan_kisi_id, kapanis_gerekcesi) = 0
         ELSE kapandi IS NOT NULL AND kapatan_kisi_id IS NOT NULL AND (hal = 'onaylandi' OR btrim(kapanis_gerekcesi) <> '') IS TRUE END
  ),
  CONSTRAINT kalite_merkezi_kurul_gec_geri_cekilmez CHECK (NOT (kip = 'gec' AND hal = 'geri_cekildi')),
  CONSTRAINT kalite_merkezi_kurul_kabul CHECK (
    num_nonnulls(kabul_zamani, kabul_kisi_id, kabul_gerekcesi) = 0
    OR (num_nonnulls(kabul_zamani, kabul_kisi_id, kabul_gerekcesi) = 3 AND kip = 'gec' AND hal = 'reddedildi' AND btrim(kabul_gerekcesi) <> '')
  )
);
CREATE UNIQUE INDEX kalite_merkezi_kurul_bekleyen_tek ON kalite_merkezi_kurul (hatali_kaydi_id) WHERE hal = 'bekliyor';
CREATE INDEX kalite_merkezi_kurul_hatali_idx ON kalite_merkezi_kurul (hatali_kaydi_id, id);
CREATE INDEX kalite_merkezi_kurul_ncr_idx ON kalite_merkezi_kurul (ncr_kimlik);

-- Kurul yalnız ileri gider: bekliyor bir kez kapanır, reddedilen bir kez kabul edilir; imzalanan karar değişmez.
CREATE FUNCTION kalite_merkezi_kurul_ileri() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'kalite_merkezi_kurul satırı silinmez' USING ERRCODE = 'P0001';
  END IF;
  IF (OLD.id, OLD.hatali_kaydi_id, OLD.ciddiyet, OLD.karar, OLD.karar_notu, OLD.ncr_kimlik, OLD.ncr_no, OLD.kip, OLD.yazan_kisi_id, OLD.yazildi)
     IS DISTINCT FROM (NEW.id, NEW.hatali_kaydi_id, NEW.ciddiyet, NEW.karar, NEW.karar_notu, NEW.ncr_kimlik, NEW.ncr_no, NEW.kip, NEW.yazan_kisi_id, NEW.yazildi) THEN
    RAISE EXCEPTION 'kalite_merkezi_kurul: imzaya giden karar değişmez' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.hal = 'bekliyor' AND NEW.hal <> 'bekliyor' AND NEW.kabul_zamani IS NULL THEN RETURN NEW; END IF;
  IF OLD.hal = 'reddedildi' AND OLD.kabul_zamani IS NULL AND NEW.kabul_zamani IS NOT NULL
     AND (OLD.hal, OLD.kapandi, OLD.kapatan_kisi_id, OLD.kapanis_gerekcesi) IS NOT DISTINCT FROM (NEW.hal, NEW.kapandi, NEW.kapatan_kisi_id, NEW.kapanis_gerekcesi) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'kalite_merkezi_kurul: kapanan kurul değişmez' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER kalite_merkezi_kurul_ileri BEFORE UPDATE OR DELETE ON kalite_merkezi_kurul
  FOR EACH ROW EXECUTE FUNCTION kalite_merkezi_kurul_ileri();
CREATE TRIGGER kalite_merkezi_kurul_bosaltilmaz BEFORE TRUNCATE ON kalite_merkezi_kurul
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

CREATE TABLE kalite_merkezi_kurul_imzasi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kurul_id int NOT NULL CONSTRAINT kalite_merkezi_kurul_imzasi_kurul REFERENCES kalite_merkezi_kurul (id),
  birim text NOT NULL CONSTRAINT kalite_merkezi_kurul_imzasi_birim_degeri CHECK (birim IN ('kalite', 'uretim', 'satin-alma', 'cam', 'kalite-yonetim', 'genel-mudur')),
  karar text NOT NULL CONSTRAINT kalite_merkezi_kurul_imzasi_karar_degeri CHECK (karar IN ('onay', 'ret')),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  aciklama text CONSTRAINT kalite_merkezi_kurul_imzasi_aciklama_bicimi CHECK (aciklama IS NULL OR (btrim(aciklama) <> '' AND char_length(aciklama) <= 500)),
  -- Yetkilisi olmayan birim adına sistem yöneticisinin imzası.
  yerine boolean NOT NULL DEFAULT false,
  CONSTRAINT kalite_merkezi_kurul_imzasi_birim_tek UNIQUE (kurul_id, birim),
  CONSTRAINT kalite_merkezi_kurul_imzasi_gerekce CHECK (aciklama IS NOT NULL OR (karar = 'onay' AND NOT yerine))
);
CREATE UNIQUE INDEX kalite_merkezi_kurul_imzasi_kisi_tek ON kalite_merkezi_kurul_imzasi (kurul_id, kisi_id) WHERE NOT yerine;
CREATE TRIGGER kalite_merkezi_kurul_imzasi_degismez BEFORE UPDATE OR DELETE ON kalite_merkezi_kurul_imzasi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER kalite_merkezi_kurul_imzasi_bosaltilmaz BEFORE TRUNCATE ON kalite_merkezi_kurul_imzasi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
