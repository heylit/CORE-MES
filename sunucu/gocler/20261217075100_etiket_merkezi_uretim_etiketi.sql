-- 4570: teslimsiz üretim etiketi teslim etiketinin yerleşimiyle basılır; katalogdaki malzeme etiketi satırı yeni kayıt türünü alır, baskı
-- kaydı tür listesi genişler. Katalog satırıdır, gerçek veri değildir; var olan baskı kayıtları değişmez.
UPDATE etiket_merkezi_etiket_turu SET kayit_turleri = '{teslim,uretim-etiketi}' WHERE kod = 'teslim';

ALTER TABLE etiket_merkezi_baski_kaydi DROP CONSTRAINT etiket_merkezi_baski_kaydi_tur,
  ADD CONSTRAINT etiket_merkezi_baski_kaydi_tur CHECK (kaynak_tur IN (
    'konum', 'raf', 'lot', 'istasyon', 'refakat', 'refakat-partisi', 'malzeme', 'kalite-durum', 'hatali-parca', 'sevk-koli', 'teslim', 'uretim-etiketi'));
