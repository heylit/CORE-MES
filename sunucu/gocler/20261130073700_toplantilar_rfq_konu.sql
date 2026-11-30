-- 3904-1 a: Üretilebilirlik gözden geçirme RFQ üzerine kurulur. Konu bağına RFQ, türlere mühendislik eklenir. Yalnız genişletme:
-- yeni sütun boş olabilir, kısıtlar yalnız genişler, var olan satır değişmez.
ALTER TABLE toplantilar_toplanti ADD COLUMN rfq_id int CONSTRAINT toplantilar_toplanti_rfq REFERENCES siparisler_rfq (id);
ALTER TABLE toplantilar_toplanti DROP CONSTRAINT toplantilar_toplanti_tek_konu;
ALTER TABLE toplantilar_toplanti ADD CONSTRAINT toplantilar_toplanti_tek_konu CHECK (num_nonnulls(proje_id, uretim_emri_id, firma_id, rfq_id) <= 1);
ALTER TABLE toplantilar_toplanti DROP CONSTRAINT toplantilar_toplanti_tur_gecerli;
ALTER TABLE toplantilar_toplanti ADD CONSTRAINT toplantilar_toplanti_tur_gecerli
  CHECK (tur IN ('uretim', 'musteri', 'proje', 'kalite', 'muhendislik', 'diger'));
CREATE INDEX toplantilar_toplanti_rfq_idx ON toplantilar_toplanti (rfq_id) WHERE rfq_id IS NOT NULL;
