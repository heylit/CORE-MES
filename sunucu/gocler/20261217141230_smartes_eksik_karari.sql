-- 4584: SmartES'te eksik grubunun "Yok say" ve geri alma kararları; defter yalnız eklenir, grubun durumu son satırdır.
CREATE TABLE smartes_eksik_karari (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  grup text NOT NULL CONSTRAINT smartes_eksik_karari_grup CHECK (btrim(grup) <> '' AND length(grup) <= 200),
  tur text NOT NULL CONSTRAINT smartes_eksik_karari_tur CHECK (tur IN ('yok-say', 'geri-al')),
  gerekce text CONSTRAINT smartes_eksik_karari_gerekce CHECK (gerekce IS NULL OR length(gerekce) <= 500),
  kisi_id int NOT NULL CONSTRAINT smartes_eksik_karari_kisi REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT smartes_eksik_karari_gerekceli CHECK (tur <> 'yok-say' OR btrim(coalesce(gerekce, '')) <> '')
);
CREATE INDEX smartes_eksik_karari_grup_sira ON smartes_eksik_karari (grup, id);
CREATE OR REPLACE TRIGGER smartes_eksik_karari_yalniz_ekleme BEFORE UPDATE OR DELETE ON smartes_eksik_karari
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
