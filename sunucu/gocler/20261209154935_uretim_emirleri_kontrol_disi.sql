-- 4298: rotadaki kontrol dış adımı emre aynı bayrakla gelir. Emrin kontrol modeli: 'eski' emirde fason arkasına kendiliğinden kontrol
-- adımı ve aktarım yolu sürer, 'rota' emirde kontrol rotadan gelir. Var olan ve bu göçten sonra açılan emirler 'eski'dir; 'rota' yeni
-- davranış birlikte gelince yazılır. Hiçbir satır yeniden yazılmaz; kısıtlar yalnız genişler.
ALTER TABLE uretim_emri
  ADD COLUMN kontrol_modeli text NOT NULL DEFAULT 'eski' CONSTRAINT uretim_emri_kontrol_modeli_degeri CHECK (kontrol_modeli IN ('eski', 'rota'));
ALTER TABLE uretim_emirleri_is_emri
  ADD COLUMN kontrol_disi boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT uretim_emirleri_is_emri_kontrol_disi_kaynaksiz CHECK (NOT kontrol_disi OR (NOT fason_firmasiz AND num_nonnulls(makine_id, kisi_id, istasyon_id, fason_firma_id) = 0)),
  ADD CONSTRAINT uretim_emirleri_is_emri_kontrol_disi_suresiz CHECK (NOT kontrol_disi OR (ayar_suresi_dk IS NULL AND birim_sure_dk IS NULL)),
  DROP CONSTRAINT uretim_emirleri_is_emri_termin_fasonda,
  ADD CONSTRAINT uretim_emirleri_is_emri_termin_fasonda CHECK (termin_gun IS NULL OR fason_firma_id IS NOT NULL OR fason_firmasiz OR kontrol_disi);
