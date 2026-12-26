-- 5104: sevkiyat aracı İdari İşler'deki aynı araca bağlanır ki servisteki ya da görevdeki araca iş verilmesin. Bağ boş açılır, kişi eşler.
ALTER TABLE sevkiyat_araci
  ADD COLUMN idari_arac_id int CONSTRAINT sevkiyat_araci_idari_arac REFERENCES idari_isler_arac (id);
-- Bir idari araç yalnız bir aktif sevkiyat aracına bağlanır; pasifleşen araç bağını tutmaz sayılır (plaka dizini gibi).
CREATE UNIQUE INDEX sevkiyat_araci_idari_arac_tek ON sevkiyat_araci (idari_arac_id) WHERE aktif;
