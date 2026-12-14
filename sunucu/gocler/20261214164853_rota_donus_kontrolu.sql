-- 4477: fason dönüşünde kontrol rota adımında seçilir (boş = GKK, karantinaya girer; 'adet_hasar' = serbest girer) ve isteğe bağlı kontrol
-- beklemesi gün olarak yazılır. Yalnız fason adımda dolu olur; var olan satırlar boş kalır, hiçbir satır yeniden yazılmaz.
ALTER TABLE rota_adimi
  ADD COLUMN donus_kontrolu text CONSTRAINT rota_adimi_donus_kontrolu_degeri CHECK (donus_kontrolu IN ('gkk', 'adet_hasar')),
  ADD COLUMN kontrol_bekleme_gun integer CONSTRAINT rota_adimi_kontrol_bekleme_gun_araligi CHECK (kontrol_bekleme_gun BETWEEN 1 AND 60),
  ADD CONSTRAINT rota_adimi_donus_kontrolu_fasonda CHECK ((donus_kontrolu IS NULL AND kontrol_bekleme_gun IS NULL) OR fason_firma_id IS NOT NULL OR fason_firmasiz);
