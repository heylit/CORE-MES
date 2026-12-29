-- 5526: kaynağında muayene adımının tanımı (nerede, kim yapar, kaç gün önce haber verilir, istenen belgeler). Boş kalan adım eski düzende yürür;
-- hiçbir satır yeniden yazılmaz. Firmada olan dış adımdır, bizde olanın yeri istasyondur.
ALTER TABLE rota_adimi
  ADD COLUMN muayene_yeri text CONSTRAINT rota_adimi_muayene_yeri_degeri CHECK (muayene_yeri IN ('bizde', 'firmada')),
  ADD COLUMN muayene_yapan text CONSTRAINT rota_adimi_muayene_yapan_degeri CHECK (muayene_yapan IN ('musteri', 'kurulus', 'kalite')),
  ADD COLUMN muayene_haber_gun int CONSTRAINT rota_adimi_muayene_haber_gun_araligi CHECK (muayene_haber_gun BETWEEN 0 AND 60),
  ADD COLUMN muayene_belgeleri text[] CONSTRAINT rota_adimi_muayene_belgeleri_sinirli
    CHECK (cardinality(muayene_belgeleri) <= 10 AND array_position(muayene_belgeleri, '') IS NULL AND array_position(muayene_belgeleri, NULL) IS NULL),
  ADD CONSTRAINT rota_adimi_muayene_firmada_dista CHECK (muayene_yeri IS DISTINCT FROM 'firmada' OR kontrol_disi),
  ADD CONSTRAINT rota_adimi_muayene_bizde_icte CHECK (muayene_yeri IS DISTINCT FROM 'bizde' OR NOT (kontrol_disi OR fason_firmasiz OR fason_firma_id IS NOT NULL));
