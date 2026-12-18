-- 4614 madde 6: açılış sayımı iptal edilebilir. İptalde stoğa yazılmış paletler ters hareketle geri alınır, bekleyenler ve tekrar görevleri
-- kapanır; sayım "iptal" olur ve bir daha açılmaz. Bitiş ve iptal ayrı izlerdir (kim, ne zaman); ikisi birden olmaz.
ALTER TABLE stok_acilis_sayimi
  DROP CONSTRAINT stok_acilis_sayimi_durum_degeri,
  ADD CONSTRAINT stok_acilis_sayimi_durum_degeri CHECK (durum IN ('acik', 'bitti', 'iptal')),
  ADD COLUMN iptal_eden_id int CONSTRAINT stok_acilis_sayimi_iptal_eden_var REFERENCES kisi,
  ADD COLUMN iptal_zamani timestamptz,
  ADD CONSTRAINT stok_acilis_sayimi_iptal_butun CHECK ((durum = 'iptal') = (iptal_zamani IS NOT NULL) AND (iptal_zamani IS NULL) = (iptal_eden_id IS NULL));
