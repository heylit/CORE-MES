-- 4620 D5d (karar madde 3 a, madde 5): -K lotu doğduğu hatalı parça kaydına bağlanır ve kalite kararını taşır. Yalnız ekleme: üç boş
-- sütun ve kısıtlar; var olan satırlar yazılmaz. Bir hatalı kaydının tek -K'si olur (kısmi UNIQUE).
ALTER TABLE stok_refakat_partisi
  ADD COLUMN hatali_kaydi_id int REFERENCES uretim_emirleri_hatali_kaydi,
  ADD COLUMN kalite_karari text CONSTRAINT stok_refakat_partisi_kalite_karari_degeri
    CHECK (kalite_karari IN ('hurda', 'red', 'rework', 'kabul', 'sartli_kabul')),
  ADD COLUMN kalite_karari_zamani timestamptz,
  ADD CONSTRAINT stok_refakat_partisi_kalite_karari_tutarli CHECK ((kalite_karari IS NULL) = (kalite_karari_zamani IS NULL));
CREATE UNIQUE INDEX stok_refakat_partisi_hatali_kaydi_tek ON stok_refakat_partisi (hatali_kaydi_id) WHERE hatali_kaydi_id IS NOT NULL;
