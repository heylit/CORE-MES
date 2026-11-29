-- NC/CAM onayı (3923-5; karar 3923 a): program proses mühendisince de yazılır, onay (imza) yalnız üretim müdüründedir; kim ve ne zaman
-- onayladığı saklanır. Yalnız ekler: boş olabilen iki sütun ve iki rol işlemi. Eski onaylı programlarda onaylayan bilinmez (boş kalır).
ALTER TABLE proses_nc_programi
  ADD COLUMN onaylayan_kisi_id int REFERENCES kisi,
  ADD COLUMN onay timestamptz,
  ADD CONSTRAINT proses_nc_programi_onay CHECK ((onaylayan_kisi_id IS NULL AND onay IS NULL) OR (durum = 'onayli' AND onaylayan_kisi_id IS NOT NULL AND onay IS NOT NULL));
CREATE INDEX proses_nc_programi_onaylayan_idx ON proses_nc_programi (onaylayan_kisi_id);

-- Bilinmeyen rol kodu NOT NULL'a takılır.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = 'proses_muhendisi'), 'proses.nc-yaz'
ON CONFLICT (rol_id, islem) DO NOTHING;
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = 'uretim_muduru'), 'proses.nc-onayla'
ON CONFLICT (rol_id, islem) DO NOTHING;
