-- 3842-1 b: toplantı aksiyonu projesiz toplantıda da proje görevi olur; görevin projesi boş olabilir. Yalnız kısıt gevşer, veri değişmez.
-- Projesiz görev yalnız toplantı aksiyonundan açılır: elle ya da şablonla açılan görevin projesi zorunlu kalır.
ALTER TABLE projeler_gorev ALTER COLUMN proje_id DROP NOT NULL,
  ADD CONSTRAINT projeler_gorev_projesiz_toplanti CHECK (proje_id IS NOT NULL OR toplanti_aksiyon_id IS NOT NULL);
