-- 4892: müşteriden dönen parçanın müşterisi, geldiği sevk ve iade nedeni. Asıl lot, emir ve sipariş sevk hareketinden okunur. Yalnız sütun
-- eklenir; önceki iade belgeleri boş kalır, bakiye ve hareket değişmez.
ALTER TABLE stok_mal_kabul ADD COLUMN musteri_firma_id int CONSTRAINT stok_mal_kabul_musteri_var REFERENCES musteri_tedarikci_firma (id),
  ADD CONSTRAINT stok_mal_kabul_musteri_yalniz_iade CHECK (musteri_firma_id IS NULL OR tur = 'iade');

ALTER TABLE stok_mal_kabul_satiri
  ADD COLUMN iade_sevk_hareket_id bigint CONSTRAINT stok_mal_kabul_satiri_iade_sevk_var REFERENCES stok_hareketi (id),
  ADD COLUMN iade_nedeni text CONSTRAINT stok_mal_kabul_satiri_iade_nedeni CHECK (iade_nedeni IN ('hatali', 'nakliye_hasari', 'yanlis_fazla', 'diger')),
  ADD COLUMN iade_aciklamasi text CONSTRAINT stok_mal_kabul_satiri_iade_aciklamasi CHECK (btrim(iade_aciklamasi) <> '' AND length(iade_aciklamasi) <= 500),
  ADD CONSTRAINT stok_mal_kabul_satiri_iade_butun CHECK (iade_nedeni IS NOT NULL OR (iade_sevk_hareket_id IS NULL AND iade_aciklamasi IS NULL)),
  ADD CONSTRAINT stok_mal_kabul_satiri_iade_aciklamali CHECK (iade_nedeni IS NULL OR iade_aciklamasi IS NOT NULL OR (iade_sevk_hareket_id IS NOT NULL AND iade_nedeni <> 'diger'));
CREATE INDEX stok_mal_kabul_satiri_iade_sevk_idx ON stok_mal_kabul_satiri (iade_sevk_hareket_id) WHERE iade_sevk_hareket_id IS NOT NULL;

-- Tetikleyici aynı kuralla yeniden yazılır; iade alanları da kabulden sonra değişmeyen sütunlardandır.
CREATE OR REPLACE FUNCTION stok_mal_kabul_satiri_logo_disi_sabit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'stok_mal_kabul_satiri silinmez' USING ERRCODE = 'P0001';
  END IF;
  IF (NEW.iade_sevk_hareket_id, NEW.iade_nedeni, NEW.iade_aciklamasi) IS DISTINCT FROM (OLD.iade_sevk_hareket_id, OLD.iade_nedeni, OLD.iade_aciklamasi) THEN
    RAISE EXCEPTION 'stok_mal_kabul_satiri yalnız Logo alanlarında değişir' USING ERRCODE = 'P0001';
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
