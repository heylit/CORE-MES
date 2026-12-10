-- 4360: rotadaki fason türü (dış üretim ya da dış muayene) emrin iş satırına kopyalanır. Boş = dış üretim; var olan satırlar boş kalır,
-- hiçbir satır yeniden yazılmaz; yalnız ekleme. Emirde yer iç üretime çevrilse de değer kalır, yalnız fasonda okunur.
ALTER TABLE uretim_emirleri_is_emri
  ADD COLUMN fason_turu text CONSTRAINT uretim_emirleri_is_emri_fason_turu_degeri CHECK (fason_turu IN ('uretim', 'muayene'));
