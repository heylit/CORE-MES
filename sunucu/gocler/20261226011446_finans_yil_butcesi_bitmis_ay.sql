-- Onayı geri alınan yılın yeni ilk bütçesi de dayandığı sürümü ve başlangıç ayını taşır: bir kez onaylanmış bitmiş ayın tutarı
-- onay geri alınıp yeniden açılarak değişmesin.
ALTER TABLE finans_yil_butcesi
  DROP CONSTRAINT finans_yil_butcesi_degisiklik,
  ADD CONSTRAINT finans_yil_butcesi_degisiklik CHECK ((onceki_id IS NULL) = (baslangic_ayi IS NULL) AND (tur = 'ilk' OR onceki_id IS NOT NULL));

CREATE OR REPLACE FUNCTION finans_yil_butcesi_denetle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.onceki_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM finans_yil_butcesi WHERE id = NEW.onceki_id AND yil = NEW.yil AND surum_no < NEW.surum_no) THEN
      RAISE EXCEPTION 'Önceki sürüm aynı yılın daha eski sürümü olmalı.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_onceki_surum';
    END IF;
    IF NEW.onceki_id IS NULL AND EXISTS (SELECT 1 FROM finans_yil_butcesi b JOIN finans_yil_butcesi_olayi o ON o.butce_id = b.id WHERE b.yil = NEW.yil AND o.islem = 'onayla') THEN
      RAISE EXCEPTION 'Bütçesi bir kez onaylanmış yılın yeni sürümü, dayandığı sürümle açılır.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_dayanak';
    END IF;
  ELSIF NEW.baslangic_ayi IS DISTINCT FROM OLD.baslangic_ayi AND (NEW.baslangic_ayi < OLD.baslangic_ayi
    OR coalesce((SELECT islem FROM finans_yil_butcesi_olayi WHERE butce_id = NEW.id ORDER BY id DESC LIMIT 1), 'geri_cek') NOT IN ('geri_cek', 'geri_gonder')) THEN
    RAISE EXCEPTION 'Başlangıç ayı yalnız taslakta ve ileri alınır.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_baslangic_ileri';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION finans_yil_butcesi_olayi_denetle() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  butce finans_yil_butcesi;
  onceki_islem text;
  onceki_kisi int;
BEGIN
  SELECT * INTO butce FROM finans_yil_butcesi WHERE id = NEW.butce_id FOR UPDATE;
  SELECT islem, kisi_id INTO onceki_islem, onceki_kisi FROM finans_yil_butcesi_olayi WHERE butce_id = NEW.butce_id ORDER BY id DESC LIMIT 1;
  IF NOT (CASE NEW.islem
    WHEN 'gonder' THEN onceki_islem IS NULL OR onceki_islem IN ('geri_cek', 'geri_gonder')
    -- İlk bütçeden vazgeçilmez: yılın bütçesi hiç açılmamış gibi görünürdü.
    WHEN 'vazgec' THEN butce.tur <> 'ilk' AND (onceki_islem IS NULL OR onceki_islem IN ('geri_cek', 'geri_gonder'))
    WHEN 'onay_geri_al' THEN onceki_islem IS NOT DISTINCT FROM 'onayla'
    ELSE onceki_islem IS NOT DISTINCT FROM 'gonder'
  END) THEN
    RAISE EXCEPTION 'Bütçenin durumu bu işleme uygun değil.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_olay_sirasi';
  END IF;
  IF NEW.islem = 'onayla' AND (NEW.kisi_id IN (butce.hazirlayan_id, onceki_kisi)
    OR EXISTS (SELECT 1 FROM finans_yil_butcesi_yazani WHERE butce_id = NEW.butce_id AND kisi_id = NEW.kisi_id)) THEN
    RAISE EXCEPTION 'Bütçeyi hazırlayan kişi onaylayamaz.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_ayri_kisi';
  END IF;
  IF butce.tur <> 'ilk' AND NEW.islem IN ('gonder', 'onayla') THEN
    IF NEW.islem = 'gonder' AND NEW.neden IS NULL THEN
      RAISE EXCEPTION 'Onaylı bütçeyi değiştiren sürüm gerekçesiz gönderilmez.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_gerekce';
    END IF;
    IF finans_yil_butcesi_gecerlisi(butce.yil) IS DISTINCT FROM butce.onceki_id THEN
      RAISE EXCEPTION 'Değiştirilen sürüm artık geçerli değil.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_onceki_gecersiz';
    END IF;
  END IF;
  IF butce.onceki_id IS NOT NULL AND NEW.islem IN ('gonder', 'onayla') THEN
    IF EXISTS (
      SELECT 1 FROM (SELECT birim_no, kalem, ay, tutar FROM finans_yil_butcesi_satiri WHERE butce_id = butce.id AND ay < butce.baslangic_ayi) y
        FULL JOIN (SELECT birim_no, kalem, ay, tutar FROM finans_yil_butcesi_satiri WHERE butce_id = butce.onceki_id AND ay < butce.baslangic_ayi) e
          ON e.kalem = y.kalem AND e.ay = y.ay AND coalesce(e.birim_no, 0) = coalesce(y.birim_no, 0)
       WHERE e.tutar IS DISTINCT FROM y.tutar) THEN
      RAISE EXCEPTION 'Başlangıç ayından önceki tutar önceki sürümden farklı.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_gecmis_ay';
    END IF;
  END IF;
  RETURN NEW;
END $$;
