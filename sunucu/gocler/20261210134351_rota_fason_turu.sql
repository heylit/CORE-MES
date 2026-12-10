-- 4360: fason adımının türü (dış üretim ya da dış muayene). Boş = dış üretim; yalnız fason adımda dolu olur. Var olan satırlar boş kalır,
-- hiçbir satır yeniden yazılmaz; yalnız ekleme.
ALTER TABLE rota_adimi
  ADD COLUMN fason_turu text CONSTRAINT rota_adimi_fason_turu_degeri CHECK (fason_turu IN ('uretim', 'muayene')),
  ADD CONSTRAINT rota_adimi_fason_turu_fasonda CHECK (fason_turu IS NULL OR fason_firma_id IS NOT NULL OR fason_firmasiz);
