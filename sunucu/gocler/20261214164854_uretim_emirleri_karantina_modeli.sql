-- 4477: yeni emirde fason dönüşü rotada GKK adımı olmadan karantinaya girer ('karantina' modeli); 'eski' ve 'rota' emirler açıldıkları
-- modelde biter. Rotadaki dönüş kontrolü ve bekleme günü iş satırına kopyalanır; GKK kararının kabul toplamı (serbest + şartlı) fason
-- satırında tutulur. Kısıt yalnız genişler (tarama NOT VALID + VALIDATE), sütunlar boş başlar, hiçbir satır yeniden yazılmaz.
ALTER TABLE uretim_emri
  DROP CONSTRAINT uretim_emri_kontrol_modeli_degeri,
  ADD CONSTRAINT uretim_emri_kontrol_modeli_degeri CHECK (kontrol_modeli IN ('eski', 'rota', 'karantina')) NOT VALID;
ALTER TABLE uretim_emri VALIDATE CONSTRAINT uretim_emri_kontrol_modeli_degeri;
ALTER TABLE uretim_emirleri_is_emri
  ADD COLUMN donus_kontrolu text CONSTRAINT uretim_emirleri_is_emri_donus_kontrolu_degeri CHECK (donus_kontrolu IN ('gkk', 'adet_hasar')),
  ADD COLUMN kontrol_bekleme_gun integer CONSTRAINT uretim_emirleri_is_emri_kontrol_bekleme_gun_araligi CHECK (kontrol_bekleme_gun BETWEEN 1 AND 60),
  ADD COLUMN gkk_kabul_adet integer CONSTRAINT uretim_emirleri_is_emri_gkk_kabul_adet_negatif_degil CHECK (gkk_kabul_adet >= 0),
  ADD CONSTRAINT uretim_emirleri_is_emri_donus_kontrolu_fasonda
    CHECK ((donus_kontrolu IS NULL AND kontrol_bekleme_gun IS NULL AND gkk_kabul_adet IS NULL) OR fason_firma_id IS NOT NULL OR fason_firmasiz);
