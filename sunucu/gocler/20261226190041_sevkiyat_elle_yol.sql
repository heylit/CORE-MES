-- Harita paketi yalnız kendi ilini kapsar; il dışındaki yerin fabrikaya uzaklığını ve süresini bilen kişi bir kez yazar, tahmin yerine o kullanılır.
ALTER TABLE sevkiyat_noktasi
  ADD COLUMN elle_kilometre numeric(6, 1),
  ADD COLUMN elle_dakika int,
  ADD CONSTRAINT sevkiyat_noktasi_elle_yol CHECK (
    (elle_kilometre IS NULL AND elle_dakika IS NULL)
    OR (elle_kilometre IS NOT NULL AND elle_dakika IS NOT NULL AND elle_kilometre > 0 AND elle_dakika > 0 AND tur <> 'fabrika')
  );
