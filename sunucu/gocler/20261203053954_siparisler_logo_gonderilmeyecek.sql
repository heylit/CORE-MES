-- 4153 (madde 1 b, 2 b): satış teklifi gönderimi kapalıyken bekleyen teklif sırası Logo'ya hiç gitmeyecek diye işaretlenir; anahtar
-- sonra açılsa da işaretli sıra gitmez (madde B a). Yeni değer kayıt numarası ve hata taşımaz.
ALTER TABLE siparisler_logo_gonderim DROP CONSTRAINT siparisler_logo_gonderim_durum;
ALTER TABLE siparisler_logo_gonderim ADD CONSTRAINT siparisler_logo_gonderim_durum
  CHECK (durum IN ('bekliyor', 'gonderildi', 'hata', 'gonderilmeyecek'));
DROP INDEX siparisler_logo_gonderim_bekleyen;
CREATE INDEX siparisler_logo_gonderim_bekleyen ON siparisler_logo_gonderim (tur, id) WHERE durum IN ('bekliyor', 'hata');
