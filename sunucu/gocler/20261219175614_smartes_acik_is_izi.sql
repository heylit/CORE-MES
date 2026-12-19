-- 4623 B: dakikalık açık iş okumasının izi (son başarılı okuma "SmartES bilgisi eski" için); liste yalnız genişler.
ALTER TABLE smartes_akis_izi DROP CONSTRAINT smartes_akis_izi_akis;
ALTER TABLE smartes_akis_izi ADD CONSTRAINT smartes_akis_izi_akis CHECK (akis IN ('red', 'ambar', 'kalite', 'tanim', 'acik-is'));
