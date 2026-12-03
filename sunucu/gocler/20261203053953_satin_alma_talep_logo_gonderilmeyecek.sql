-- 4153 (madde 1 b, 2 b): talep fişi gönderimi kapalıyken bekleyen talep Logo'ya hiç gitmeyecek diye işaretlenir; anahtar sonra açılsa da
-- işaretli talep gitmez (madde B a). Yeni değer kayıt numarası ve hata taşımaz; kuyruk dizini yalnız bekliyor ve hatayı kapsar.
ALTER TABLE satin_alma_talep DROP CONSTRAINT satin_alma_talep_logo_durumu;
ALTER TABLE satin_alma_talep ADD CONSTRAINT satin_alma_talep_logo_durumu
  CHECK (logo_gonderim_durumu IN ('bekliyor', 'gonderildi', 'hata', 'gonderilmeyecek'));
