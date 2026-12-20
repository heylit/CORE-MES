-- 4636 A: Logo'ya gitmiş teklif sürümünün Logo'daki onay durumu (1 onay bekliyor, 2 onaylanmadı, 4 onaylandı) CORE kabul ve reddiyle eşitlenir.
-- Bütün sütunlar boş başlar; gönderilen boşsa Logo'da teklifin açıldığı durum (1) sayılır. Var olan satırlar değişmez.
ALTER TABLE siparisler_logo_gonderim
  ADD COLUMN logo_durumu_gonderilen smallint CONSTRAINT siparisler_logo_gonderim_logo_durumu CHECK (logo_durumu_gonderilen IN (1, 2, 4)),
  -- Gönderimde olan değer: sonuç gelince boşalır; sonucu bilinmeyen gönderimde kalır ve kendiliğinden yinelenmez.
  ADD COLUMN logo_durumu_gonderiliyor smallint CONSTRAINT siparisler_logo_gonderim_logo_durumu_gonderiliyor CHECK (logo_durumu_gonderiliyor IN (1, 2, 4)),
  ADD COLUMN logo_durumu_hata text CONSTRAINT siparisler_logo_gonderim_logo_durumu_hata CHECK (char_length(logo_durumu_hata) <= 2000),
  ADD COLUMN logo_durumu_zaman timestamptz;
