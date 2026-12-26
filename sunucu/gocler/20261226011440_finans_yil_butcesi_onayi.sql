-- 4947 madde 22, dilim 3: okuyucular onaylı yılı tanır. Onay komutu bütün okuyucular geçince açılır; kuralları şimdiden veritabanındadır.
ALTER TABLE finans_yil_butcesi_olayi
  DROP CONSTRAINT finans_yil_butcesi_olayi_islem,
  DROP CONSTRAINT finans_yil_butcesi_olayi_neden_gerekli,
  ADD CONSTRAINT finans_yil_butcesi_olayi_islem CHECK (islem IN ('gonder', 'geri_cek', 'geri_gonder', 'onayla', 'onay_geri_al')),
  ADD CONSTRAINT finans_yil_butcesi_olayi_neden_gerekli CHECK (islem NOT IN ('geri_gonder', 'onay_geri_al') OR neden IS NOT NULL);

-- Olay sırası: onaylanan sürüm bir daha açılmaz, yalnız onayı geri alınır; değişiklik yeni sürümdür. Bütçeyi açan, gönderen ya da tutar
-- giren kişi (yönetici de) onaylayamaz. Üst satır kilidi aynı sürüme eşzamanlı iki olayı sıraya sokar.
CREATE FUNCTION finans_yil_butcesi_olayi_denetle() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  hazirlayan int;
  onceki_islem text;
  onceki_kisi int;
BEGIN
  SELECT hazirlayan_id INTO hazirlayan FROM finans_yil_butcesi WHERE id = NEW.butce_id FOR UPDATE;
  SELECT islem, kisi_id INTO onceki_islem, onceki_kisi FROM finans_yil_butcesi_olayi WHERE butce_id = NEW.butce_id ORDER BY id DESC LIMIT 1;
  IF NOT (CASE NEW.islem
    WHEN 'gonder' THEN onceki_islem IS NULL OR onceki_islem IN ('geri_cek', 'geri_gonder')
    WHEN 'onay_geri_al' THEN onceki_islem IS NOT DISTINCT FROM 'onayla'
    ELSE onceki_islem IS NOT DISTINCT FROM 'gonder'
  END) THEN
    RAISE EXCEPTION 'Bütçenin durumu bu işleme uygun değil.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_olay_sirasi';
  END IF;
  IF NEW.islem = 'onayla' AND (NEW.kisi_id IN (hazirlayan, onceki_kisi)
    OR EXISTS (SELECT 1 FROM finans_yil_butcesi_satiri WHERE butce_id = NEW.butce_id AND yazan_id = NEW.kisi_id)) THEN
    RAISE EXCEPTION 'Bütçeyi hazırlayan kişi onaylayamaz.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_ayri_kisi';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER finans_yil_butcesi_olayi_sira BEFORE INSERT ON finans_yil_butcesi_olayi FOR EACH ROW EXECUTE FUNCTION finans_yil_butcesi_olayi_denetle();

-- Tutar yalnız taslakta yazılır: onaydaki, onaylı ve onayı geri alınmış sürüm kilitlidir.
CREATE OR REPLACE FUNCTION finans_yil_butcesi_satiri_denetle() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE butce int := CASE WHEN TG_OP = 'DELETE' THEN OLD.butce_id ELSE NEW.butce_id END;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.butce_id <> OLD.butce_id THEN
    RAISE EXCEPTION 'Bütçe satırı başka sürüme taşınmaz.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_kilitli';
  END IF;
  IF (SELECT islem FROM finans_yil_butcesi_olayi WHERE butce_id = butce ORDER BY id DESC LIMIT 1) IN ('gonder', 'onayla', 'onay_geri_al') THEN
    RAISE EXCEPTION 'Onaya gönderilmiş bütçenin tutarı değişmez.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_kilitli';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
