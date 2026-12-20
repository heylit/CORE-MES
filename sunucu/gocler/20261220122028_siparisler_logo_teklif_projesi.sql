-- 4636 B: Logo'ya gitmiş teklif sürümünün Logo'daki proje kodu. Teklif önce projesiyle gider; proje bekletirse projesiz gider ve kod sonradan
-- aynı teklife yazılır. Bütün sütunlar boş başlar; var olan satırlar değişmez.
ALTER TABLE siparisler_logo_gonderim
  -- CORE'un bildiği, Logo'daki teklifte yazılı proje kodu (yardımcı geri okuyup bildirdi); boşsa projesiz.
  ADD COLUMN logo_proje_kodu text CONSTRAINT siparisler_logo_gonderim_logo_proje_kodu CHECK (char_length(logo_proje_kodu) BETWEEN 1 AND 100),
  -- Teklifin projesi Logo'da yokken ilk bekleme anı; 10 dakika dolunca teklif projesiz gider.
  ADD COLUMN logo_proje_bekleme timestamptz,
  -- Gönderimde olan kod: sonuç gelince boşalır; sonucu bilinmeyende kalır ve kendiliğinden yinelenmez.
  ADD COLUMN logo_proje_gonderiliyor text CONSTRAINT siparisler_logo_gonderim_logo_proje_gonderiliyor CHECK (char_length(logo_proje_gonderiliyor) BETWEEN 1 AND 100),
  ADD COLUMN logo_proje_hata text CONSTRAINT siparisler_logo_gonderim_logo_proje_hata CHECK (char_length(logo_proje_hata) <= 2000),
  ADD COLUMN logo_proje_istek timestamptz,
  -- Yardımcı uç tanımıyor ya da alan ölçülmemişse bu ana kadar sorulmaz (kalıcı bekleme).
  ADD COLUMN logo_proje_sonraki timestamptz;
