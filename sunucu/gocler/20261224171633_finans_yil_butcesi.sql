-- 4947 madde 22, dilim 1: yıllık bütçe birim ve kalem başına tek tabloda girilir. Eski iki bütçe tutarı taşınmaz ve değişmez.
-- İlk yıl 2027'dir: 2026 eski iki kayıtla kapanır.
CREATE TABLE finans_yil_butcesi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  yil smallint NOT NULL CONSTRAINT finans_yil_butcesi_yil CHECK (yil BETWEEN 2027 AND 2100),
  surum_no smallint NOT NULL CONSTRAINT finans_yil_butcesi_surum_no CHECK (surum_no > 0),
  hazirlayan_id int NOT NULL REFERENCES kisi (id),
  olusturma timestamptz NOT NULL DEFAULT now(),
  surum int NOT NULL DEFAULT 1 CONSTRAINT finans_yil_butcesi_surum CHECK (surum > 0),
  CONSTRAINT finans_yil_butcesi_tekil UNIQUE (yil, surum_no)
);

-- Durum sütunu yoktur: son olay belirler. Olay yalnız eklenir, sürümün satırı onay yüzünden değişmez.
CREATE TABLE finans_yil_butcesi_olayi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  butce_id int NOT NULL REFERENCES finans_yil_butcesi (id),
  islem text NOT NULL CONSTRAINT finans_yil_butcesi_olayi_islem CHECK (islem IN ('gonder', 'geri_cek', 'geri_gonder')),
  kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  neden text CONSTRAINT finans_yil_butcesi_olayi_neden CHECK (length(btrim(neden)) BETWEEN 3 AND 300),
  CONSTRAINT finans_yil_butcesi_olayi_neden_gerekli CHECK (islem <> 'geri_gonder' OR neden IS NOT NULL)
);
CREATE INDEX finans_yil_butcesi_olayi_butce ON finans_yil_butcesi_olayi (butce_id, id DESC);
CREATE TRIGGER finans_yil_butcesi_olayi_yalniz_ekleme BEFORE UPDATE OR DELETE ON finans_yil_butcesi_olayi FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();

-- Birim İK departmanıdır; boş birim "Şirket geneli"dir. Sıfır ile boş ayrıdır: girilmeyen ayın satırı yoktur.
CREATE TABLE finans_yil_butcesi_satiri (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  butce_id int NOT NULL REFERENCES finans_yil_butcesi (id),
  birim_no int REFERENCES ik_departman (no),
  kalem text NOT NULL CONSTRAINT finans_yil_butcesi_satiri_kalem
    CHECK (kalem IN ('gelir', 'uretim_maliyeti', 'personel', 'egitim', 'bakim_kalibrasyon', 'genel_yonetim', 'yatirim')),
  ay smallint NOT NULL CONSTRAINT finans_yil_butcesi_satiri_ay CHECK (ay BETWEEN 1 AND 12),
  tutar numeric(18,2) NOT NULL CONSTRAINT finans_yil_butcesi_satiri_tutar CHECK (tutar >= 0),
  yazan_id int NOT NULL REFERENCES kisi (id),
  CONSTRAINT finans_yil_butcesi_satiri_tekil UNIQUE NULLS NOT DISTINCT (butce_id, birim_no, kalem, ay)
);

-- Onaya gönderilmiş bütçenin tutarı ekrandan bağımsız olarak kilitlidir.
CREATE FUNCTION finans_yil_butcesi_satiri_denetle() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE butce int := CASE WHEN TG_OP = 'DELETE' THEN OLD.butce_id ELSE NEW.butce_id END;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.butce_id <> OLD.butce_id THEN
    RAISE EXCEPTION 'Bütçe satırı başka sürüme taşınmaz.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_kilitli';
  END IF;
  IF (SELECT islem FROM finans_yil_butcesi_olayi WHERE butce_id = butce ORDER BY id DESC LIMIT 1) = 'gonder' THEN
    RAISE EXCEPTION 'Onaya gönderilmiş bütçenin tutarı değişmez.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_yil_butcesi_kilitli';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER finans_yil_butcesi_satiri_kilit BEFORE INSERT OR UPDATE OR DELETE ON finans_yil_butcesi_satiri
  FOR EACH ROW EXECUTE FUNCTION finans_yil_butcesi_satiri_denetle();
