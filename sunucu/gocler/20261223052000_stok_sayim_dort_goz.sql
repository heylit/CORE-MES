-- 4745: dört göz ayarı (stok.sayim-dort-goz) kapalıyken sayan kendi farkını karara bağlar; kayıt bunu taşır. İşaret tam olarak karar
-- verenin sayan olduğu satırdadır: işaretsiz kendi kararı ve başkasının kararında işaret yazılmaz, bekleyen satır işaretsizdir.
-- Var olan satırlar false kalır (o güne dek kural her zaman açıktı); veri silinmez ya da dönüştürülmez.
ALTER TABLE stok_sayim_farki ADD COLUMN dort_gozsuz boolean NOT NULL DEFAULT false;
ALTER TABLE stok_sayim_farki DROP CONSTRAINT stok_sayim_farki_ikinci_kisi;
ALTER TABLE stok_sayim_farki ADD CONSTRAINT stok_sayim_farki_ikinci_kisi CHECK (dort_gozsuz = (karar_kisi_id IS NOT DISTINCT FROM sayan_kisi_id));
