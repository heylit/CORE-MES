-- 4706: üretim lotunun malzeme kartı teslim etiketinin şablonuyla basılır; katalogdaki malzeme etiketi satırı yeni kayıt türünü alır,
-- baskı kaydı ve "Basılmayacak" işaretinin tür listeleri genişler. Katalog satırıdır, gerçek veri değildir; var olan kayıtlar değişmez.
UPDATE etiket_merkezi_etiket_turu SET kayit_turleri = '{teslim,uretim-etiketi,malzeme-karti}' WHERE kod = 'teslim';

ALTER TABLE etiket_merkezi_baski_kaydi DROP CONSTRAINT etiket_merkezi_baski_kaydi_tur,
  ADD CONSTRAINT etiket_merkezi_baski_kaydi_tur CHECK (kaynak_tur IN (
    'konum', 'raf', 'lot', 'istasyon', 'refakat', 'refakat-partisi', 'malzeme', 'kalite-durum', 'hatali-parca', 'sevk-koli', 'teslim', 'uretim-etiketi',
    'acilis-satiri', 'malzeme-karti'));
ALTER TABLE etiket_merkezi_atlanan DROP CONSTRAINT etiket_merkezi_atlanan_tur,
  ADD CONSTRAINT etiket_merkezi_atlanan_tur CHECK (tur IN ('mal-kabul', 'kalite-durum', 'refakat-partisi', 'hatali-parca', 'teslim', 'uretim-etiketi', 'malzeme-karti'));
