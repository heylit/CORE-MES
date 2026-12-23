-- 4763: Logo'da teslim tarihi olmayan satış siparişi CORE'da termini boş açılır; tarih uydurulmaz, termin CORE'da girilir. Elle açılan
-- siparişte termin zorunlu kalır (kısıt). Yalnız gevşetir ve ekler: hiçbir satır değişmez, silinmez. Geri alma: termini boş satır varken
-- SET NOT NULL uygulanamaz; önce o siparişlerin termini girilir.
ALTER TABLE siparisler_siparis
  ALTER COLUMN termin DROP NOT NULL,
  ADD COLUMN logo_terminsiz boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT siparisler_siparis_termin CHECK (termin IS NOT NULL OR logo_terminsiz);
