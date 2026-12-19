-- 4624 bölüm 2: tezgâh başına beş değerin okunacağı öğe elle seçilebilir; seçim yoksa otomatik kural. İş mili sıcaklığı özette tutulur.
-- Yalnız ekler: var olan satırlar seçimsiz (otomatik) kalır.
ALTER TABLE tezgah_makine_esleme
  ADD COLUMN is_mili_yuku_ogesi text CONSTRAINT tezgah_makine_esleme_is_mili_yuku_ogesi CHECK (char_length(is_mili_yuku_ogesi) BETWEEN 1 AND 100),
  ADD COLUMN is_mili_hizi_ogesi text CONSTRAINT tezgah_makine_esleme_is_mili_hizi_ogesi CHECK (char_length(is_mili_hizi_ogesi) BETWEEN 1 AND 100),
  ADD COLUMN is_mili_sicakligi_ogesi text CONSTRAINT tezgah_makine_esleme_is_mili_sicakligi_ogesi CHECK (char_length(is_mili_sicakligi_ogesi) BETWEEN 1 AND 100),
  ADD COLUMN takim_ogesi text CONSTRAINT tezgah_makine_esleme_takim_ogesi CHECK (char_length(takim_ogesi) BETWEEN 1 AND 100),
  ADD COLUMN ilerleme_ogesi text CONSTRAINT tezgah_makine_esleme_ilerleme_ogesi CHECK (char_length(ilerleme_ogesi) BETWEEN 1 AND 100);
ALTER TABLE tezgah_okuma ADD COLUMN is_mili_sicakligi numeric;
