-- 4991: PFMEA satırı, iş öğesi ve işlev operasyona kimlikle bağlanır; OP numarası rotada yeniden dizilince kayıt başka operasyona geçmez.
-- op_no sütunu değişmez. Kayda yazılan numara, PFMEA açıldıktan sonra yürürlükte olan bir revizyonun ekrandaki numarasıdır: aday operasyonlar
-- yalnız o revizyonlardan toplanır (PFMEA açılmadan önce yerini yenisine bırakmış revizyon sayılmaz). Tek aday varsa kimlik dolar; yoksa ya
-- da birden çoksa boş kalır ve ekranda "operasyonu belirsiz" görünür.
ALTER TABLE proses_pfmea_satiri ADD COLUMN operasyon_id int CONSTRAINT proses_pfmea_satiri_operasyon_kimligi REFERENCES rota_op_numarasi (id);
ALTER TABLE proses_pfmea_is_ogesi ADD COLUMN operasyon_id int CONSTRAINT proses_pfmea_is_ogesi_operasyon_kimligi REFERENCES rota_op_numarasi (id);
ALTER TABLE proses_pfmea_islev ADD COLUMN operasyon_id int CONSTRAINT proses_pfmea_islev_operasyon_kimligi REFERENCES rota_op_numarasi (id);
ALTER TABLE proses_pfmea_satiri ADD CONSTRAINT proses_pfmea_satiri_operasyon_butun CHECK (operasyon_id IS NULL OR op_no IS NOT NULL);

CREATE VIEW gecici_4991_tek_operasyon AS
  SELECT p.malzeme_id, a.op_no, min(a.operasyon_id) AS operasyon_id
    FROM proses_pfmea p
    JOIN rota_revizyonu r ON r.malzeme_id = p.malzeme_id AND r.yururluge_alma IS NOT NULL
    JOIN rota_adimi a ON a.revizyon_id = r.id AND a.malzeme_id = p.malzeme_id
   WHERE NOT EXISTS (SELECT 1 FROM rota_revizyonu y
                      WHERE y.rota_id = r.rota_id AND y.yururluge_alma > r.yururluge_alma AND y.yururluge_alma <= p.olusturma)
   GROUP BY p.malzeme_id, a.op_no HAVING count(DISTINCT a.operasyon_id) = 1;

UPDATE proses_pfmea_satiri x SET operasyon_id = t.operasyon_id FROM gecici_4991_tek_operasyon t WHERE t.malzeme_id = x.malzeme_id AND t.op_no = x.op_no;
UPDATE proses_pfmea_is_ogesi x SET operasyon_id = t.operasyon_id FROM gecici_4991_tek_operasyon t WHERE t.malzeme_id = x.malzeme_id AND t.op_no = x.op_no;
UPDATE proses_pfmea_islev x SET operasyon_id = t.operasyon_id FROM gecici_4991_tek_operasyon t WHERE t.malzeme_id = x.malzeme_id AND t.op_no = x.op_no;

DROP VIEW gecici_4991_tek_operasyon;

DO $$
DECLARE n_satir int; n_oge int; n_islev int;
BEGIN
  SELECT count(*) INTO n_satir FROM proses_pfmea_satiri WHERE op_no IS NOT NULL AND operasyon_id IS NULL;
  SELECT count(*) INTO n_oge FROM proses_pfmea_is_ogesi WHERE operasyon_id IS NULL;
  SELECT count(*) INTO n_islev FROM proses_pfmea_islev WHERE operasyon_id IS NULL;
  RAISE NOTICE '4991 sonrasi: operasyonu belirsiz kalan zincir %, is ogesi %, islev %', n_satir, n_oge, n_islev;
END $$;
