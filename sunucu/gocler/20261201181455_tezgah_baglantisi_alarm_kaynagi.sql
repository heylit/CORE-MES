-- Tezgâh deneme sayfası (kart 4128): alarmı kumandadan okunamayan tezgâhta (Heidenhain kod 22) geçişte alarmın alınacağı kaynak.
-- Yalnız boş olabilen sütun ekler; var olan satırlarda boş kalır (seçilmedi). Veri silmez, dönüştürmez.
ALTER TABLE tezgah_makine_esleme
  ADD COLUMN alarm_kaynagi text CONSTRAINT tezgah_makine_esleme_alarm_kaynagi CHECK (alarm_kaynagi IN ('smartes', 'terminal'));
