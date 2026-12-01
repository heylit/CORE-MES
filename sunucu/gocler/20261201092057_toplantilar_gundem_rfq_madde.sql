-- 4057 a: RFQ maddelerinden açılan toplantıda gündem maddesi RFQ'nun bir maddesine bağlıdır; toplantıda form yerinde açılır,
-- yazılan RFQ'ya kaydolur (tek giriş). Yalnız ekleme: boş olabilen sütun, var olan satır değişmez. Anahtar "<tür>:<ad>" biçimidir;
-- anlamını ve toplantının RFQ konulu olmasını uygulama denetler (siparisler/disari, toplantilar/servis).
ALTER TABLE toplantilar_gundem ADD COLUMN rfq_madde text
  CONSTRAINT toplantilar_gundem_rfq_madde_bicim CHECK (rfq_madde ~ '^[a-z0-9]+(-[a-z0-9]+)*:[a-z0-9]+(-[a-z0-9]+)*$' AND length(rfq_madde) <= 80);
