-- 4947: genel gider alımının bütçe kalemi talep kategorisinden okunur. Boş kalan kategori "kalemi eşlenmemiş" sayılır, kalem uydurulmaz.
-- Personel satın almadan geçmez.
ALTER TABLE satin_alma_talep_kategorisi ADD COLUMN butce_kalemi text
  CONSTRAINT satin_alma_talep_kategorisi_butce_kalemi CHECK (butce_kalemi IN ('uretim_maliyeti', 'egitim', 'bakim_kalibrasyon', 'genel_yonetim', 'yatirim'));
