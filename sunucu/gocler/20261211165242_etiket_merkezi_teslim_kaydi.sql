-- Malzeme etiketi teslim kaydından basılır (4404): katalog satırı kayıt türünü alır, "Basılmayacak" işareti teslimi de kabul eder.
-- Katalog satırıdır, gerçek veri değildir; yalnız bu satır değişir. İşaret tablosunda var olan satırlar değişmez, liste yalnız genişler.
UPDATE etiket_merkezi_etiket_turu SET kayit_turleri = '{teslim}' WHERE kod = 'teslim';

ALTER TABLE etiket_merkezi_atlanan DROP CONSTRAINT etiket_merkezi_atlanan_tur,
  ADD CONSTRAINT etiket_merkezi_atlanan_tur CHECK (tur IN ('mal-kabul', 'kalite-durum', 'refakat-partisi', 'hatali-parca', 'teslim'));
