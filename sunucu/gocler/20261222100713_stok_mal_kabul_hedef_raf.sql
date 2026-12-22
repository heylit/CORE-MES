-- 4682 (karar b, 22.12): giriş kalite kontrolüne giden kalemin onaydan sonra konacağı raf mal kabulde seçilebilir. Yalnız bilgidir:
-- bakiye, hareket ve rezervasyon değişmez; "Rafa yerleştir" penceresinde hazır gelir. Var olan satırlar boş kalır, veri yazılmaz.
ALTER TABLE stok_mal_kabul_satiri ADD COLUMN hedef_konum_id integer CONSTRAINT stok_mal_kabul_satiri_hedef_konum_var REFERENCES stok_konum (id);

-- Tetikleyici aynı kuralla yeniden yazılır; hedef raf da kabulden sonra değişmeyen sütunlardandır.
CREATE OR REPLACE FUNCTION stok_mal_kabul_satiri_logo_disi_sabit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'stok_mal_kabul_satiri silinmez' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.siparis_satir_id IS NULL AND NEW.siparis_satir_id IS NOT NULL
     AND OLD.fason_is_emri_id IS NOT NULL
     AND (NEW.mal_kabul_id, NEW.sira, NEW.malzeme_id, NEW.sayilan_miktar, NEW.parti_id, NEW.konum_id, NEW.hareket_id, NEW.fason_cikis_hareket_id, NEW.fason_is_emri_id, NEW.hedef_konum_id)
       IS NOT DISTINCT FROM (OLD.mal_kabul_id, OLD.sira, OLD.malzeme_id, OLD.sayilan_miktar, OLD.parti_id, OLD.konum_id, OLD.hareket_id, OLD.fason_cikis_hareket_id, OLD.fason_is_emri_id, OLD.hedef_konum_id)
     AND EXISTS (SELECT 1 FROM stok_mal_kabul m WHERE m.id = OLD.mal_kabul_id AND m.tur = 'satin_alma') THEN
    RETURN NEW;
  END IF;
  IF (NEW.mal_kabul_id, NEW.sira, NEW.malzeme_id, NEW.sayilan_miktar, NEW.parti_id, NEW.konum_id, NEW.hareket_id, NEW.siparis_satir_id, NEW.fason_cikis_hareket_id, NEW.fason_is_emri_id, NEW.hedef_konum_id)
     IS DISTINCT FROM (OLD.mal_kabul_id, OLD.sira, OLD.malzeme_id, OLD.sayilan_miktar, OLD.parti_id, OLD.konum_id, OLD.hareket_id, OLD.siparis_satir_id, OLD.fason_cikis_hareket_id, OLD.fason_is_emri_id, OLD.hedef_konum_id) THEN
    RAISE EXCEPTION 'stok_mal_kabul_satiri yalnız Logo alanlarında değişir' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
