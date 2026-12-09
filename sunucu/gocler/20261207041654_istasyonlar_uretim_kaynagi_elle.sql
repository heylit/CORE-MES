-- 4248 K: üretim kaynağı Terminal, SmartES ve Elle'den birkaçı olabilir. 'ikisi' = Terminal + SmartES (geçiş dönemi), 'yok' = yalnız elle.
-- Yalnız ekler: izin verilen değerler genişler, elle sütunu eklenir. Var olan kaynak değerleri değişmez; elle ilk değeri bugünkü davranıştır
-- (terminal kaynaklıda açık, SmartES kaynaklıda kapalı: elle giriş SmartES makinesinde zaten reddedilir). Makinede boş elle istasyonun
-- elle seçimine uyar; kaynağı boş makine bütünüyle istasyona uyar.
ALTER TABLE istasyon
  DROP CONSTRAINT istasyon_sayim_kaynagi_degeri,
  ADD CONSTRAINT istasyon_sayim_kaynagi_degeri CHECK (sayim_kaynagi IN ('terminal', 'smartes', 'ikisi', 'yok')),
  ADD COLUMN elle_giris boolean NOT NULL DEFAULT true;
UPDATE istasyon SET elle_giris = false WHERE sayim_kaynagi = 'smartes';
ALTER TABLE istasyon ADD CONSTRAINT istasyon_kaynak_bos_degil CHECK (sayim_kaynagi <> 'yok' OR elle_giris);

ALTER TABLE makine
  DROP CONSTRAINT makine_uretim_kaynagi_degeri,
  ADD CONSTRAINT makine_uretim_kaynagi_degeri CHECK (uretim_kaynagi IN ('terminal', 'smartes', 'ikisi', 'yok')),
  ADD COLUMN elle_giris boolean;
UPDATE makine SET elle_giris = (uretim_kaynagi = 'terminal') WHERE uretim_kaynagi IS NOT NULL;
ALTER TABLE makine ADD CONSTRAINT makine_kaynak_bos_degil CHECK (uretim_kaynagi IS DISTINCT FROM 'yok' OR elle_giris IS DISTINCT FROM false);
