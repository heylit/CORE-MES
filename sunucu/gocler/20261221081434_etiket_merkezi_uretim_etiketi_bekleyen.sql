-- 4652 D2: teslimsiz üretim etiketi Basılacaklar'da bekler; "Basılmayacak" işareti bu türü de kabul eder. Yalnız izin listesi genişler;
-- işaret tablosundaki satırlar silinmez, değişmez.
ALTER TABLE etiket_merkezi_atlanan DROP CONSTRAINT etiket_merkezi_atlanan_tur,
  ADD CONSTRAINT etiket_merkezi_atlanan_tur CHECK (tur IN ('mal-kabul', 'kalite-durum', 'refakat-partisi', 'hatali-parca', 'teslim', 'uretim-etiketi'));
