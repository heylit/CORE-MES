-- Teslimde basılan malzeme etiketi (4404): katalogda hazır tür ve baskı kaydı tür listesine 'teslim'. Katalog satırıdır, gerçek veri
-- değildir. Yalnız eklenir: var olan satırlar değişmez, silinmez; kayıt kaynağı (teslim kaydı) basım dilimiyle bağlanır.
INSERT INTO etiket_merkezi_etiket_turu (kod, ad, sahip_modul, tetik, alanlar, sablon_turu, kayit_turleri, durum, disaridaki_yol, sira) VALUES
  ('teslim', 'Malzeme etiketi · teslim', 'stok', 'İstasyondan istasyona "Etiket bas ve teslim et" denince',
   'QR (TS), teslim no, parça no ve adı, yapıldığı ve sonraki istasyon, adet, statü, emir no, lot, gönderen ve zaman', 'teslim', '{}', 'hazir', NULL, 55);

ALTER TABLE etiket_merkezi_baski_kaydi DROP CONSTRAINT etiket_merkezi_baski_kaydi_tur,
  ADD CONSTRAINT etiket_merkezi_baski_kaydi_tur CHECK (kaynak_tur IN (
    'konum', 'raf', 'lot', 'istasyon', 'refakat', 'refakat-partisi', 'malzeme', 'kalite-durum', 'hatali-parca', 'sevk-koli', 'teslim'));
