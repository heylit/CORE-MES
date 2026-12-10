-- Tezgâh sayaç öğesi seçimi (kart 4347 D3): birden çok PartCount gönderen tezgâhta sayılacak öğe eşlemede seçilir; her sayaç satırı
-- hangi öğeden okunduğunu taşır ki öğe değişince yeni değer artış sayılmasın, taban olsun. Yalnız boş olabilen sütun ekler; var olan
-- satırlarda boş kalır (eşlemede: ilk sayaç; sayaç satırında: eski kural, ilk PartCount). Veri silmez, dönüştürmez.
ALTER TABLE tezgah_makine_esleme ADD COLUMN sayac_ogesi text CONSTRAINT tezgah_makine_esleme_sayac_ogesi CHECK (char_length(sayac_ogesi) BETWEEN 1 AND 100);
ALTER TABLE tezgah_sayac_artisi ADD COLUMN sayac_ogesi text CONSTRAINT tezgah_sayac_artisi_sayac_ogesi CHECK (char_length(sayac_ogesi) BETWEEN 1 AND 100);
