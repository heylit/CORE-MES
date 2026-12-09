-- 4298: fason sonrası kontrol (GKK, kaynağında muayene) rotada kaynaksız, gün süreli dış adım olarak durur. Ayrı bayrak: fason sayılmaz
-- (gidiş, dönüş, dış işlem emri görmez); var olan satırlar false kalır, hiçbir satır yeniden yazılmaz; kısıtlar yalnız genişler.
ALTER TABLE rota_adimi
  ADD COLUMN kontrol_disi boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT rota_adimi_kontrol_disi_kaynaksiz CHECK (NOT kontrol_disi OR (NOT fason_firmasiz AND num_nonnulls(makine_id, kisi_id, istasyon_id, fason_firma_id) = 0)),
  ADD CONSTRAINT rota_adimi_kontrol_disi_suresiz CHECK (NOT kontrol_disi OR (ayar_suresi_dk IS NULL AND birim_sure_dk IS NULL)),
  DROP CONSTRAINT rota_adimi_termin_fasonda,
  ADD CONSTRAINT rota_adimi_termin_fasonda CHECK (termin_gun IS NULL OR fason_firma_id IS NOT NULL OR fason_firmasiz OR kontrol_disi);
