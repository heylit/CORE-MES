-- Sorumluluk matrisi (RACI, 3974 b): her faaliyette rolün harfi bilgi amaçlıdır, yetki vermez. Tesis matrisi ana kaynaktır;
-- iş merkezi ya da istasyon kapsamında yalnız tesisten farklı hücre yazılır ('-' o kapsamda boş demektir).
-- Yalnız ekler: iki yeni tablo ve bir rol işlemi.
CREATE TABLE raci_faaliyeti (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  surec text NOT NULL CONSTRAINT raci_faaliyeti_surec CHECK (surec IN ('uretim', 'plan', 'kalite', 'tedarik', 'finans', 'bakim', 'diger')),
  ad text NOT NULL CONSTRAINT raci_faaliyeti_ad_bos CHECK (btrim(ad) <> '' AND length(ad) <= 120),
  aciklama text CONSTRAINT raci_faaliyeti_aciklama_uzun CHECK (length(aciklama) <= 200),
  sira int NOT NULL DEFAULT 0,
  aktif boolean NOT NULL DEFAULT true,
  surum integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX raci_faaliyeti_ad_tekil ON raci_faaliyeti (lower(btrim(ad)));

-- Kapsam: ikisi de boşsa tesis; en çok biri dolu. Kapsamın kaydı silinirse farkları da gider.
CREATE TABLE raci_hucresi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  faaliyet_id int NOT NULL REFERENCES raci_faaliyeti ON DELETE CASCADE,
  rol_id int NOT NULL REFERENCES rol ON DELETE CASCADE,
  is_merkezi_id int REFERENCES is_merkezi ON DELETE CASCADE,
  istasyon_id int REFERENCES istasyon ON DELETE CASCADE,
  harf text NOT NULL CONSTRAINT raci_hucresi_harf CHECK (harf IN ('R', 'A', 'C', 'I', '-')),
  degistiren_kisi_id int NOT NULL REFERENCES kisi,
  degisme timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT raci_hucresi_tek_kapsam CHECK (is_merkezi_id IS NULL OR istasyon_id IS NULL),
  CONSTRAINT raci_hucresi_tesiste_bos_yok CHECK (harf <> '-' OR is_merkezi_id IS NOT NULL OR istasyon_id IS NOT NULL)
);
CREATE UNIQUE INDEX raci_hucresi_tekil ON raci_hucresi (faaliyet_id, rol_id, coalesce(is_merkezi_id, 0), coalesce(istasyon_id, 0));
CREATE INDEX raci_hucresi_is_merkezi_idx ON raci_hucresi (is_merkezi_id) WHERE is_merkezi_id IS NOT NULL;
CREATE INDEX raci_hucresi_istasyon_idx ON raci_hucresi (istasyon_id) WHERE istasyon_id IS NOT NULL;
CREATE INDEX raci_hucresi_rol_idx ON raci_hucresi (rol_id);
CREATE INDEX raci_hucresi_kisi_idx ON raci_hucresi (degistiren_kisi_id);

-- Bilinmeyen rol kodu NOT NULL'a takılır.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = 'uretim_muduru'), 'kisiler.raci-yaz'
ON CONFLICT (rol_id, islem) DO NOTHING;
