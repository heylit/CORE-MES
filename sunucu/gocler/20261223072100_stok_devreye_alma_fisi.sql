-- 4760 D2: devreye almanın stok hareketleri emrin olağan sarf ve giriş fişine karışmaz, kendi fişine bağlanır. Üç tür: düşülen hammadde,
-- depoya giren bitmiş parça ve ara parça (yalnız bilgi, Logo'da karşılığı yok). Var olan fişler değişmez.
ALTER TABLE stok_malzeme_fisi ADD COLUMN devreye_alma_id int CONSTRAINT stok_malzeme_fisi_devreye_alma_fk REFERENCES smartes_devreye_alma (id);
ALTER TABLE stok_malzeme_fisi DROP CONSTRAINT stok_malzeme_fisi_tur_degeri;
ALTER TABLE stok_malzeme_fisi ADD CONSTRAINT stok_malzeme_fisi_tur_degeri CHECK (
  tur IN ('sarf', 'uretim_girisi', 'fire', 'sayim_fazlasi', 'sayim_eksigi', 'ambar', 'devreye_sarf', 'devreye_giris', 'devreye_ara'));
ALTER TABLE stok_malzeme_fisi ADD CONSTRAINT stok_malzeme_fisi_devreye_bagi CHECK ((devreye_alma_id IS NOT NULL) = (tur IN ('devreye_sarf', 'devreye_giris', 'devreye_ara')));
CREATE UNIQUE INDEX stok_malzeme_fisi_devreye_turu_tek ON stok_malzeme_fisi (devreye_alma_id, tur) WHERE devreye_alma_id IS NOT NULL;
