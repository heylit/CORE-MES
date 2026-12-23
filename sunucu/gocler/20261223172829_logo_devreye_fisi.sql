-- 4760 D4: devreye alma fişleri Logo'ya yalnız elle gider. Kuyruk gönderim şeklini belge türünden okur; sarf ve üretimden giriş türüyle
-- girseler o türün "otomatik" ayarında kişi basmadan giderlerdi. Var olan satırlar değişmez.
ALTER TABLE logo_malzeme_fisi_giden
  DROP CONSTRAINT logo_malzeme_fisi_giden_belge_turu,
  ADD CONSTRAINT logo_malzeme_fisi_giden_belge_turu
    CHECK (belge_turu IN ('sarf-fisi', 'uretim-girisi', 'fire-fisi', 'sayim-fazlasi', 'sayim-eksigi', 'ambar-fisi', 'devreye-sarf', 'devreye-giris'));
