-- 5303: ay kilitlenirken yazılmakta olan kayıt kilitli ayın içinde kalıyordu. İki denetim işlevi okumadan önce kilitlemeyle ortak sıraya girer:
-- kilitleme yazılmakta olan kaydı bekler, sonra gelen kayıt yeni kilidi görür. Kayıtlar birbirini beklemez.
-- plpgsql ve VOLATILE: her deyim yeni anlık görüntü alır, sırayı bekleyen kayıt beklerken konan kilidi okur. Tablo ve kayıt değişmez.
-- Anahtar sunucu/cekirdek/kilit.ts'nin semaliKilitAnahtariSql kalıbıdır; adı finans/servis.ts'deki DONEM_KILIDI ile aynıdır.
CREATE OR REPLACE FUNCTION finans_donem_kilitli(p_tarih date) RETURNS boolean LANGUAGE plpgsql VOLATILE AS $$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(hashtext(coalesce(current_schema(), '') || ':' || 'finans-donem-kilidi'));
  RETURN coalesce((SELECT islem = 'kilitle' FROM finans_donem_kilidi WHERE donem = to_char(p_tarih, 'YYYY-MM') ORDER BY id DESC LIMIT 1), false);
END $$;

CREATE OR REPLACE FUNCTION finans_donem_sonrasi_kilitli(p_tarih date) RETURNS boolean LANGUAGE plpgsql VOLATILE AS $$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(hashtext(coalesce(current_schema(), '') || ':' || 'finans-donem-kilidi'));
  RETURN EXISTS (
    SELECT 1 FROM (SELECT DISTINCT ON (donem) donem, islem FROM finans_donem_kilidi ORDER BY donem, id DESC) son
     WHERE son.islem = 'kilitle' AND son.donem >= to_char(p_tarih, 'YYYY-MM'));
END $$;
