-- 4560 D3 (karar tur 2 a, 17.12): fason işinden dönüş hizmet sipariş satırı olmadan da yazılır ve "Sipariş bağı bekliyor" kalır;
-- bağ Mal kabul'de sonradan kurulur. Satır hangi fason işinden döndüğünü taşır (fason_is_emri_id; bağlamada iş ve firma denetimi bununla,
-- yeni satırlarda yazılır, eski satırlar boş kalır). Tetikleyici yalnız şu geçişe izin verir: fason işi dönüşü satırında sipariş satırı
-- boşken bir kez doldurulur, başka sütun değişmez. Var olan satır değişmez; yalnız boş olabilen sütun ve gevşetme.
DO $$
DECLARE
  satir bigint;
BEGIN
  SELECT count(*) INTO satir FROM stok_mal_kabul_satiri;
  RAISE NOTICE 'stok_fason_donus_siparis_bagi: % mal kabul satırı değişmez (yalnız tetikleyici gevşer).', satir;
END $$;

ALTER TABLE stok_mal_kabul_satiri ADD COLUMN fason_is_emri_id int CONSTRAINT stok_mal_kabul_satiri_fason_isi_var REFERENCES uretim_emirleri_is_emri;
-- Fason işi dönüşü giden kartla (fason_cikis) yazılmaz; ikisi birlikte olmaz.
ALTER TABLE stok_mal_kabul_satiri ADD CONSTRAINT stok_mal_kabul_satiri_fason_isi_tek CHECK (fason_is_emri_id IS NULL OR (fason_cikis_hareket_id IS NULL AND hareket_id IS NOT NULL));
CREATE INDEX stok_mal_kabul_satiri_siparis_bekleyen ON stok_mal_kabul_satiri (id) WHERE fason_is_emri_id IS NOT NULL AND siparis_satir_id IS NULL;

CREATE OR REPLACE FUNCTION stok_mal_kabul_satiri_logo_disi_sabit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'stok_mal_kabul_satiri silinmez' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.siparis_satir_id IS NULL AND NEW.siparis_satir_id IS NOT NULL
     AND OLD.fason_is_emri_id IS NOT NULL
     AND (NEW.mal_kabul_id, NEW.sira, NEW.malzeme_id, NEW.sayilan_miktar, NEW.parti_id, NEW.konum_id, NEW.hareket_id, NEW.fason_cikis_hareket_id, NEW.fason_is_emri_id)
       IS NOT DISTINCT FROM (OLD.mal_kabul_id, OLD.sira, OLD.malzeme_id, OLD.sayilan_miktar, OLD.parti_id, OLD.konum_id, OLD.hareket_id, OLD.fason_cikis_hareket_id, OLD.fason_is_emri_id)
     AND EXISTS (SELECT 1 FROM stok_mal_kabul m WHERE m.id = OLD.mal_kabul_id AND m.tur = 'satin_alma') THEN
    RETURN NEW;
  END IF;
  IF (NEW.mal_kabul_id, NEW.sira, NEW.malzeme_id, NEW.sayilan_miktar, NEW.parti_id, NEW.konum_id, NEW.hareket_id, NEW.siparis_satir_id, NEW.fason_cikis_hareket_id, NEW.fason_is_emri_id)
     IS DISTINCT FROM (OLD.mal_kabul_id, OLD.sira, OLD.malzeme_id, OLD.sayilan_miktar, OLD.parti_id, OLD.konum_id, OLD.hareket_id, OLD.siparis_satir_id, OLD.fason_cikis_hareket_id, OLD.fason_is_emri_id) THEN
    RAISE EXCEPTION 'stok_mal_kabul_satiri yalnız Logo alanlarında değişir' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
