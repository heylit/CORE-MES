-- 4604 D5: is merkezi alani (istasyon alanlarini kapsayan cerceve) ve istasyonun giris/cikis alani Fabrika Haritasi'nda karelerden secilir.
-- Yalniz ekleme: var olan satir degismez. Alanlar donussuzdur (bolumun eksenine paralel); olcu ve salon ici kurali digerleriyle aynidir.

CREATE TABLE atolye_is_merkezi_yeri (
  is_merkezi_id int PRIMARY KEY REFERENCES is_merkezi,
  salon_id int NOT NULL REFERENCES atolye_salon,
  x numeric(6, 2) NOT NULL,
  z numeric(6, 2) NOT NULL,
  genislik numeric(5, 2) NOT NULL,
  derinlik numeric(5, 2) NOT NULL,
  CONSTRAINT atolye_is_merkezi_yeri_olcusu CHECK (genislik BETWEEN 0.2 AND 500 AND derinlik BETWEEN 0.2 AND 500)
);
CREATE INDEX atolye_is_merkezi_yeri_salon_idx ON atolye_is_merkezi_yeri (salon_id);

CREATE TABLE atolye_istasyon_alani (
  istasyon_id int NOT NULL REFERENCES istasyon,
  yon text NOT NULL CONSTRAINT atolye_istasyon_alani_yon_degeri CHECK (yon IN ('giris', 'cikis')),
  salon_id int NOT NULL REFERENCES atolye_salon,
  x numeric(6, 2) NOT NULL,
  z numeric(6, 2) NOT NULL,
  genislik numeric(5, 2) NOT NULL,
  derinlik numeric(5, 2) NOT NULL,
  PRIMARY KEY (istasyon_id, yon),
  CONSTRAINT atolye_istasyon_alani_olcusu CHECK (genislik BETWEEN 0.2 AND 500 AND derinlik BETWEEN 0.2 AND 500)
);
CREATE INDEX atolye_istasyon_alani_salon_idx ON atolye_istasyon_alani (salon_id);

-- Salon icinde kalma denetimi iki yeni tabloyu da kapsar (salon kuculunce ve alan yazilinca).
CREATE OR REPLACE FUNCTION atolye_salon_icinde() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  disarida text;
BEGIN
  IF TG_TABLE_NAME = 'atolye_salon' THEN
    SELECT string_agg(o, ', ') INTO disarida FROM (
      SELECT 'istasyon ' || istasyon_id AS o FROM atolye_istasyon_yeri y
       WHERE y.salon_id = NEW.id AND NOT atolye_salonda(NEW.id, y.x, y.z, y.donus, y.genislik, y.derinlik)
      UNION ALL
      SELECT 'makine ' || makine_id FROM atolye_makine_yeri y
       WHERE y.salon_id = NEW.id AND NOT atolye_salonda(NEW.id, y.x, y.z, y.donus, y.genislik, y.derinlik)
      UNION ALL
      SELECT 'is merkezi ' || is_merkezi_id FROM atolye_is_merkezi_yeri y
       WHERE y.salon_id = NEW.id AND NOT atolye_salonda(NEW.id, y.x, y.z, 0, y.genislik, y.derinlik)
      UNION ALL
      SELECT 'istasyon ' || istasyon_id || ' ' || yon FROM atolye_istasyon_alani y
       WHERE y.salon_id = NEW.id AND NOT atolye_salonda(NEW.id, y.x, y.z, 0, y.genislik, y.derinlik)
      UNION ALL
      SELECT 'raf ' || r.kod FROM atolye_raf r
       WHERE r.salon_id = NEW.id AND NOT atolye_salonda(NEW.id, r.x, r.z, r.donus, r.bolme_sayisi * r.bolme_genisligi, r.derinlik)
      UNION ALL
      SELECT 'alan ' || a.ad FROM atolye_alan a
       WHERE a.salon_id = NEW.id AND NOT atolye_salonda(NEW.id, a.x, a.z, a.donus, a.genislik, a.derinlik)
      UNION ALL
      SELECT 'duvar ' || d.id FROM atolye_duvar d
       WHERE d.salon_id = NEW.id AND NOT (least(d.bas_x, d.son_x) >= -0.01 AND greatest(d.bas_x, d.son_x) <= NEW.genislik + 0.01
         AND least(d.bas_z, d.son_z) >= -0.01 AND greatest(d.bas_z, d.son_z) <= NEW.derinlik + 0.01)
    ) t;
  ELSIF TG_TABLE_NAME = 'atolye_istasyon_yeri' THEN
    IF NOT atolye_salonda(NEW.salon_id, NEW.x, NEW.z, NEW.donus, NEW.genislik, NEW.derinlik) THEN
      disarida := 'istasyon ' || NEW.istasyon_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'atolye_makine_yeri' THEN
    IF NOT atolye_salonda(NEW.salon_id, NEW.x, NEW.z, NEW.donus, NEW.genislik, NEW.derinlik) THEN
      disarida := 'makine ' || NEW.makine_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'atolye_is_merkezi_yeri' THEN
    IF NOT atolye_salonda(NEW.salon_id, NEW.x, NEW.z, 0, NEW.genislik, NEW.derinlik) THEN
      disarida := 'is merkezi ' || NEW.is_merkezi_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'atolye_istasyon_alani' THEN
    IF NOT atolye_salonda(NEW.salon_id, NEW.x, NEW.z, 0, NEW.genislik, NEW.derinlik) THEN
      disarida := 'istasyon ' || NEW.istasyon_id || ' ' || NEW.yon;
    END IF;
  ELSIF TG_TABLE_NAME = 'atolye_raf' THEN
    IF NOT atolye_salonda(NEW.salon_id, NEW.x, NEW.z, NEW.donus, NEW.bolme_sayisi * NEW.bolme_genisligi, NEW.derinlik) THEN
      disarida := 'raf ' || NEW.kod;
    END IF;
  ELSIF TG_TABLE_NAME = 'atolye_alan' THEN
    IF NOT atolye_salonda(NEW.salon_id, NEW.x, NEW.z, NEW.donus, NEW.genislik, NEW.derinlik) THEN
      disarida := 'alan ' || NEW.ad;
    END IF;
  ELSIF TG_TABLE_NAME = 'atolye_duvar' THEN
    IF NOT EXISTS (SELECT 1 FROM atolye_salon s WHERE s.id = NEW.salon_id
         AND least(NEW.bas_x, NEW.son_x) >= -0.01 AND greatest(NEW.bas_x, NEW.son_x) <= s.genislik + 0.01
         AND least(NEW.bas_z, NEW.son_z) >= -0.01 AND greatest(NEW.bas_z, NEW.son_z) <= s.derinlik + 0.01) THEN
      disarida := 'duvar';
    END IF;
  END IF;
  IF disarida IS NOT NULL THEN
    RAISE EXCEPTION 'Öğe salonun dışına taşıyor: %', disarida
      USING ERRCODE = 'check_violation', CONSTRAINT = 'atolye_salon_icinde';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER atolye_is_merkezi_yeri_salon_icinde AFTER INSERT OR UPDATE ON atolye_is_merkezi_yeri
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION atolye_salon_icinde();
CREATE CONSTRAINT TRIGGER atolye_istasyon_alani_salon_icinde AFTER INSERT OR UPDATE ON atolye_istasyon_alani
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION atolye_salon_icinde();
