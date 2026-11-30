-- Yalnız ekleme ve onay kilidi satır tetikleyicisidir; TRUNCATE onları atlar. Revizyon, olay defteri ve kayıt toptan boşaltılamaz.
CREATE TRIGGER formlar_sablon_surumu_bosaltilmaz BEFORE TRUNCATE ON formlar_sablon_surumu
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER formlar_kayit_olayi_bosaltilmaz BEFORE TRUNCATE ON formlar_kayit_olayi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER formlar_kayit_bosaltilmaz BEFORE TRUNCATE ON formlar_kayit
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
