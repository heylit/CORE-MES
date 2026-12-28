-- 5416: depo, gidişi araç planını beklemeden gönderir. Çıkışın aracı ve şoförü (araç planı onaylanmadan giden "Bizim araç") kalemde durur; taşımayı seçen yer 'depo' olabilir.
ALTER TABLE sevkiyat_bekleyen
  ADD COLUMN cikis_arac_id int CONSTRAINT sevkiyat_bekleyen_cikis_araci REFERENCES sevkiyat_araci (id),
  ADD COLUMN cikis_sofor_kisi_id int CONSTRAINT sevkiyat_bekleyen_cikis_soforu REFERENCES kisi (id),
  ADD CONSTRAINT sevkiyat_bekleyen_cikis_araci_gidiste CHECK ((cikis_arac_id IS NULL AND cikis_sofor_kisi_id IS NULL) OR (yon = 'gidis' AND tasima = 'biz' AND depo_zamani IS NOT NULL)),
  DROP CONSTRAINT sevkiyat_bekleyen_son_yazan_yer,
  ADD CONSTRAINT sevkiyat_bekleyen_son_yazan_yer CHECK (son_yazan_yer IN ('tum-isler', 'satin-alma', 'sevkiyat', 'otomatik', 'depo'));
CREATE INDEX sevkiyat_bekleyen_cikis_araci_dizini ON sevkiyat_bekleyen (cikis_arac_id) WHERE cikis_arac_id IS NOT NULL;
CREATE INDEX sevkiyat_bekleyen_cikis_soforu_dizini ON sevkiyat_bekleyen (cikis_sofor_kisi_id) WHERE cikis_sofor_kisi_id IS NOT NULL;
