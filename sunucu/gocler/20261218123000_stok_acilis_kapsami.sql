-- 4614: açılış sayımı bir yerde yapılır: bütün depo, bir raf ya da tek göz. Raf ve göz sayımının konum kümesi açılışta dondurulur
-- (sayım sürerken rafa eklenen ya da başka rafa taşınan göz kapsamı değiştirmez); palet yazımı, görüntü ve kesişme denetimi bu kümeye bakar.
-- Aynı depoda kesişmeyen yerler aynı anda sayılır; kesişme depo kilidi altında serviste denetlenir, dizinler aynı düzeyde ikinci açık sayımı tutar.
ALTER TABLE stok_acilis_sayimi
  ADD COLUMN kapsam_tur text NOT NULL DEFAULT 'depo' CONSTRAINT stok_acilis_sayimi_kapsam_degeri CHECK (kapsam_tur IN ('depo', 'raf', 'goz')),
  -- Raf iki modelden biridir: Fabrika Haritası rafı (gözleri stok_konum.atolye_goz_id ile bağlı) ya da haritaya geçmemiş eski stok rafı.
  ADD COLUMN raf_id int CONSTRAINT stok_acilis_sayimi_raf_var REFERENCES stok_raf,
  ADD COLUMN atolye_raf_id int CONSTRAINT stok_acilis_sayimi_harita_rafi_var REFERENCES atolye_raf,
  ADD COLUMN konum_id int CONSTRAINT stok_acilis_sayimi_konum_var REFERENCES stok_konum,
  ADD CONSTRAINT stok_acilis_sayimi_kapsam_butun CHECK (
    (raf_id IS NOT NULL OR atolye_raf_id IS NOT NULL) = (kapsam_tur = 'raf') AND (raf_id IS NULL OR atolye_raf_id IS NULL)
    AND (konum_id IS NOT NULL) = (kapsam_tur = 'goz'));

DROP INDEX stok_acilis_sayimi_acik_tek;
CREATE UNIQUE INDEX stok_acilis_sayimi_acik_depo_tek ON stok_acilis_sayimi (depo_id) WHERE durum = 'acik' AND kapsam_tur = 'depo';
CREATE UNIQUE INDEX stok_acilis_sayimi_acik_raf_tek ON stok_acilis_sayimi (raf_id) WHERE durum = 'acik' AND kapsam_tur = 'raf';
CREATE UNIQUE INDEX stok_acilis_sayimi_acik_harita_raf_tek ON stok_acilis_sayimi (atolye_raf_id) WHERE durum = 'acik' AND kapsam_tur = 'raf';
CREATE UNIQUE INDEX stok_acilis_sayimi_acik_goz_tek ON stok_acilis_sayimi (konum_id) WHERE durum = 'acik' AND kapsam_tur = 'goz';

-- Raf ve göz sayımının açılıştaki konum kümesi; yalnız eklenir. Depo sayımının kümesi yoktur (deponun bütün konumları).
CREATE TABLE stok_acilis_kapsami (
  sayim_id int NOT NULL CONSTRAINT stok_acilis_kapsami_sayim_var REFERENCES stok_acilis_sayimi,
  konum_id int NOT NULL CONSTRAINT stok_acilis_kapsami_konum_var REFERENCES stok_konum,
  CONSTRAINT stok_acilis_kapsami_tek PRIMARY KEY (sayim_id, konum_id)
);
CREATE INDEX stok_acilis_kapsami_konum_idx ON stok_acilis_kapsami (konum_id);
CREATE TRIGGER stok_acilis_kapsami_yalniz_ekleme BEFORE UPDATE OR DELETE ON stok_acilis_kapsami
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_acilis_kapsami_bosaltma_yok BEFORE TRUNCATE ON stok_acilis_kapsami
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
