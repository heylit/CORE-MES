-- Yasal kontrol raporu eklenince tamamlanır: kayıt sonucunu taşır, kalem tamamlanmayı bekleyen kaydına bağlanır. Sonucu boş kayıt bu
-- kuraldan öncekidir ya da yasal kontrol değildir; geriye dönük sonuç yazılmaz. Rapor dosyası `dosya` modülünün bağındadır.
-- Bağ tek sütunludur: iki tablo birbirine bağlı olduğu için sıfırdan başlama yalnız boşaltılabilen bağı çözer. Kaydın kalemini servis sağlar.
ALTER TABLE idari_isler_kontrol_kaydi
  ALTER COLUMN sonraki_tarih DROP NOT NULL,
  ADD COLUMN sonuc text CONSTRAINT idari_isler_kontrol_kaydi_sonuc CHECK (sonuc IN ('uygun', 'uygun-degil')),
  ADD CONSTRAINT idari_isler_kontrol_kaydi_sonuc_tarih CHECK ((sonraki_tarih IS NULL) = (sonuc IS NOT DISTINCT FROM 'uygun-degil')),
  ADD CONSTRAINT idari_isler_kontrol_kaydi_sonuc_belge CHECK (sonuc IS NULL OR belge_no IS NOT NULL);

ALTER TABLE idari_isler_kontrol
  ADD COLUMN bekleyen_kayit_id int,
  ADD CONSTRAINT idari_isler_kontrol_bekleyen FOREIGN KEY (bekleyen_kayit_id) REFERENCES idari_isler_kontrol_kaydi (id);
CREATE INDEX idari_isler_kontrol_bekleyen_idx ON idari_isler_kontrol (bekleyen_kayit_id) WHERE bekleyen_kayit_id IS NOT NULL;
