-- 4947 madde 22, dilim 7: onaylı bütçe, geçerli kalırken yeni sürümle değişir. Değişiklik geçerli sürümün üstüne ve bir başlangıç ayından
-- itibaren açılır; önceki ayların tutarı o sürümünkiyle aynıdır, sapma sonradan silinemez.
ALTER TABLE finans_yil_butcesi
  ADD COLUMN tur text NOT NULL DEFAULT 'ilk' CONSTRAINT finans_yil_butcesi_tur CHECK (tur IN ('ilk', 'revizyon', 'aktarim', 'ek_odenek')),
  ADD COLUMN onceki_id int CONSTRAINT finans_yil_butcesi_onceki REFERENCES finans_yil_butcesi (id),
  ADD COLUMN baslangic_ayi smallint CONSTRAINT finans_yil_butcesi_baslangic CHECK (baslangic_ayi BETWEEN 1 AND 12),
  ADD CONSTRAINT finans_yil_butcesi_degisiklik CHECK ((tur = 'ilk') = (onceki_id IS NULL) AND (tur = 'ilk') = (baslangic_ayi IS NULL));

DROP TRIGGER finans_yil_butcesi_kimlik ON finans_yil_butcesi;
CREATE TRIGGER finans_yil_butcesi_kimlik BEFORE UPDATE OF yil, surum_no, hazirlayan_id, olusturma, tur, onceki_id OR DELETE ON finans_yil_butcesi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();

-- Sürümde tutar yazan ve boşaltan herkes. Satır yalnız son yazanı taşır, boşaltılan hücrenin satırı kalmaz; onlar da onaylayamaz.
CREATE TABLE finans_yil_butcesi_yazani (
  butce_id int NOT NULL REFERENCES finans_yil_butcesi (id),
  kisi_id int NOT NULL REFERENCES kisi (id),
  PRIMARY KEY (butce_id, kisi_id)
);
INSERT INTO finans_yil_butcesi_yazani (butce_id, kisi_id) SELECT DISTINCT butce_id, yazan_id FROM finans_yil_butcesi_satiri;
CREATE TRIGGER finans_yil_butcesi_yazani_yalniz_ekleme BEFORE UPDATE OR DELETE ON finans_yil_butcesi_yazani FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();

ALTER TABLE finans_yil_butcesi_olayi
  DROP CONSTRAINT finans_yil_butcesi_olayi_islem,
  DROP CONSTRAINT finans_yil_butcesi_olayi_neden,
  ADD CONSTRAINT finans_yil_butcesi_olayi_islem CHECK (islem IN ('gonder', 'geri_cek', 'geri_gonder', 'onayla', 'onay_geri_al', 'vazgec')),
  ADD CONSTRAINT finans_yil_butcesi_olayi_neden CHECK (length(btrim(neden)) BETWEEN 3 AND CASE WHEN islem = 'gonder' THEN 1000 ELSE 300 END);

-- Yılın geçerli sürümü: son olayı onay olan en büyük numaralı sürüm.
CREATE FUNCTION finans_yil_butcesi_gecerlisi(aranan_yil int) RETURNS int LANGUAGE sql STABLE AS $$
  SELECT b.id FROM finans_yil_butcesi b
   WHERE b.yil = aranan_yil AND (SELECT o.islem FROM finans_yil_butcesi_olayi o WHERE o.butce_id = b.id ORDER BY o.id DESC LIMIT 1) = 'onayla'
   ORDER BY b.surum_no DESC LIMIT 1
$$;

CREATE FUNCTION finans_yil_butcesi_denetle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.onceki_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM finans_yil_butcesi WHERE id = NEW.onceki_id AND yil = NEW.yil AND surum_no < NEW.surum_no) THEN
      RAISE EXCEPTION 'Önceki sürüm aynı yılın daha eski sürümü olmalı.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_onceki_surum';
    END IF;
  ELSIF NEW.baslangic_ayi IS DISTINCT FROM OLD.baslangic_ayi AND (NEW.baslangic_ayi < OLD.baslangic_ayi
    OR coalesce((SELECT islem FROM finans_yil_butcesi_olayi WHERE butce_id = NEW.id ORDER BY id DESC LIMIT 1), 'geri_cek') NOT IN ('geri_cek', 'geri_gonder')) THEN
    RAISE EXCEPTION 'Başlangıç ayı yalnız taslakta ve ileri alınır.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_baslangic_ileri';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER finans_yil_butcesi_zincir BEFORE INSERT OR UPDATE OF baslangic_ayi ON finans_yil_butcesi FOR EACH ROW EXECUTE FUNCTION finans_yil_butcesi_denetle();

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

-- Tutar yalnız taslakta yazılır. Başlangıçtan önceki ayda satır yalnız önceki sürümdekiyle aynıysa yazılır, yalnız orada yoksa silinir.
CREATE OR REPLACE FUNCTION finans_yil_butcesi_satiri_denetle() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  satir finans_yil_butcesi_satiri := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  butce finans_yil_butcesi;
  onceki_tutar numeric;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.butce_id <> OLD.butce_id THEN
    RAISE EXCEPTION 'Bütçe satırı başka sürüme taşınmaz.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_kilitli';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.birim_no, NEW.kalem, NEW.ay) IS DISTINCT FROM (OLD.birim_no, OLD.kalem, OLD.ay) THEN
    RAISE EXCEPTION 'Bütçe satırının birimi, kalemi ve ayı değişmez.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_kilitli';
  END IF;
  IF (SELECT islem FROM finans_yil_butcesi_olayi WHERE butce_id = satir.butce_id ORDER BY id DESC LIMIT 1) IN ('gonder', 'onayla', 'onay_geri_al', 'vazgec') THEN
    RAISE EXCEPTION 'Onaya gönderilmiş bütçenin tutarı değişmez.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_kilitli';
  END IF;
  SELECT * INTO butce FROM finans_yil_butcesi WHERE id = satir.butce_id;
  IF satir.ay < butce.baslangic_ayi THEN
    SELECT tutar INTO onceki_tutar FROM finans_yil_butcesi_satiri
     WHERE butce_id = butce.onceki_id AND birim_no IS NOT DISTINCT FROM satir.birim_no AND kalem = satir.kalem AND ay = satir.ay;
    IF (CASE WHEN TG_OP = 'DELETE' THEN onceki_tutar IS NOT NULL ELSE onceki_tutar IS DISTINCT FROM satir.tutar END) THEN
      RAISE EXCEPTION 'Başlangıç ayından önceki tutar değişmez.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_gecmis_ay';
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    INSERT INTO finans_yil_butcesi_yazani (butce_id, kisi_id) VALUES (NEW.butce_id, NEW.yazan_id) ON CONFLICT DO NOTHING;
  END IF;
  RETURN satir;
END $$;
