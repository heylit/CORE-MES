-- Hata zincirine kararlı kimlik (3966, 3970 a): liste her kayıtta bütün yazıldığı için sıra kayar; kontrol planı zincire (malzeme, zincir no)
-- ile bağlanır. Numara parça başına artar, silinen zincirin numarası yeniden verilmez (sayaç başlıkta). Yalnız ekler: var olan satırın
-- numarası bugünkü sırasıdır.
ALTER TABLE proses_pfmea ADD COLUMN son_zincir_no int NOT NULL DEFAULT 0 CONSTRAINT proses_pfmea_son_zincir_no CHECK (son_zincir_no >= 0);
ALTER TABLE proses_pfmea_satiri ADD COLUMN zincir_no int CONSTRAINT proses_pfmea_satiri_zincir_no CHECK (zincir_no > 0);
UPDATE proses_pfmea_satiri SET zincir_no = sira;
UPDATE proses_pfmea p SET son_zincir_no = s.en FROM (SELECT malzeme_id, max(sira) AS en FROM proses_pfmea_satiri GROUP BY malzeme_id) s WHERE s.malzeme_id = p.malzeme_id;
ALTER TABLE proses_pfmea_satiri ADD CONSTRAINT proses_pfmea_satiri_zincir_tekil UNIQUE (malzeme_id, zincir_no);
