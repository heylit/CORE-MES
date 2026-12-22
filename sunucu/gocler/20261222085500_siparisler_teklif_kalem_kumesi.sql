-- 4687 D2: verilmiş teklif düzenlenince kalemler yeni bir kümeye yazılır, eski sürümler kendi kalemleriyle kalır. Bugüne kadar her teklifin
-- tek kümesi vardı, varsayılan 1 doğru değerdir. Sürümün bütün fiyatlarının tek kümede olduğunu bileşik yabancı anahtarlar tutar.
-- İkinci küme yazıldıktan sonra bu göç geri alınamaz: eski kod iki kümenin kalemlerini tek liste sayar.
ALTER TABLE siparisler_teklif_satiri
  ADD COLUMN kalem_kumesi smallint NOT NULL DEFAULT 1 CONSTRAINT siparisler_teklif_satiri_kalem_kumesi CHECK (kalem_kumesi >= 1),
  ADD CONSTRAINT siparisler_teklif_satiri_kume_sira_tek UNIQUE (teklif_id, kalem_kumesi, sira),
  ADD CONSTRAINT siparisler_teklif_satiri_kume_anahtari UNIQUE (id, kalem_kumesi);
ALTER TABLE siparisler_teklif_satiri DROP CONSTRAINT siparisler_teklif_satiri_sira_tek;
ALTER TABLE siparisler_teklif_surumu
  ADD COLUMN kalem_kumesi smallint NOT NULL DEFAULT 1,
  ADD CONSTRAINT siparisler_teklif_surumu_kume_anahtari UNIQUE (id, kalem_kumesi);
ALTER TABLE siparisler_teklif_fiyati
  ADD COLUMN kalem_kumesi smallint NOT NULL DEFAULT 1,
  ADD CONSTRAINT siparisler_teklif_fiyati_surum_kumesi FOREIGN KEY (surum_id, kalem_kumesi) REFERENCES siparisler_teklif_surumu (id, kalem_kumesi),
  ADD CONSTRAINT siparisler_teklif_fiyati_satir_kumesi FOREIGN KEY (satir_id, kalem_kumesi) REFERENCES siparisler_teklif_satiri (id, kalem_kumesi);
