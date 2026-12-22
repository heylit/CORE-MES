-- 4674: imza ve onay yetkileri sayfasının revizyonlu tablosu. Yalnız bilgi verir; hiçbir onay bu tablolardan karar almaz.
-- Yayımlanan revizyon belgedir: servis atlansa da değişmez. Yeni yetki yeni revizyonla gelir.
CREATE TABLE imza_yetkisi_revizyonu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no int NOT NULL CONSTRAINT imza_yetkisi_revizyonu_no_tekil UNIQUE CHECK (no >= 0),
  belge_no text CHECK (btrim(belge_no) <> ''),
  belge_adi text CHECK (btrim(belge_adi) <> ''),
  belge_sahibi text CHECK (btrim(belge_sahibi) <> ''),
  durum text NOT NULL DEFAULT 'taslak' CHECK (durum IN ('taslak', 'yayinda')),
  kurul_karar_no text CHECK (btrim(kurul_karar_no) <> ''),
  yururluk date,
  degisiklik_notu text CHECK (btrim(degisiklik_notu) <> ''),
  kurallar text[] NOT NULL DEFAULT '{}' CHECK (array_position(kurallar, NULL) IS NULL),
  surum integer NOT NULL DEFAULT 1,
  olusturan_kisi_id int NOT NULL REFERENCES kisi,
  olusturma timestamptz NOT NULL DEFAULT now(),
  yayimlayan_kisi_id int REFERENCES kisi,
  yayim_zamani timestamptz,
  CONSTRAINT imza_yetkisi_revizyonu_karar_yururluk CHECK (kurul_karar_no IS NULL OR yururluk IS NOT NULL),
  CONSTRAINT imza_yetkisi_revizyonu_yayim_butun
    CHECK ((durum = 'yayinda') = (yayim_zamani IS NOT NULL) AND (durum = 'yayinda') = (yayimlayan_kisi_id IS NOT NULL))
);
CREATE UNIQUE INDEX imza_yetkisi_revizyonu_tek_taslak ON imza_yetkisi_revizyonu (durum) WHERE durum = 'taslak';

CREATE TABLE imza_yetkisi_isi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  revizyon_id int NOT NULL REFERENCES imza_yetkisi_revizyonu ON DELETE CASCADE,
  sira int NOT NULL CHECK (sira >= 0),
  bolum text NOT NULL CHECK (btrim(bolum) <> ''),
  ad text NOT NULL CHECK (btrim(ad) <> ''),
  aciklama text CHECK (btrim(aciklama) <> ''),
  gorus text CHECK (btrim(gorus) <> ''),
  arama_sozcukleri text CHECK (btrim(arama_sozcukleri) <> ''),
  olcu text NOT NULL CHECK (olcu IN ('yok', 'tl', 'yuzde')),
  tur text NOT NULL DEFAULT 'standart' CHECK (tur IN ('standart', 'cift-sabit', 'kisiye-gore', 'metin')),
  cift_imza_esigi numeric(18, 2),
  -- Taslağa kopyalanan işin geldiği satır: adı ya da bölümü değişen iş fark listesinde "çıkarıldı, eklendi" diye ikiye bölünmez.
  onceki_is_id int REFERENCES imza_yetkisi_isi,
  CONSTRAINT imza_yetkisi_isi_esik CHECK (cift_imza_esigi IS NULL OR (cift_imza_esigi > 0 AND olcu <> 'yok' AND tur = 'standart'))
);
-- Veritabanının küçük harf çevirisi kurulumun diline bağlıdır; Türkçe harfler önce elle eşlenir.
CREATE UNIQUE INDEX imza_yetkisi_isi_ad_tekil
  ON imza_yetkisi_isi (revizyon_id, lower(translate(btrim(bolum), 'IİıŞĞÜÖÇ', 'iiişğüöç')), lower(translate(btrim(ad), 'IİıŞĞÜÖÇ', 'iiişğüöç')));

CREATE TABLE imza_yetkisi_hucresi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  is_id int NOT NULL REFERENCES imza_yetkisi_isi ON DELETE CASCADE,
  rol text NOT NULL CHECK (rol IN ('birim-sefi', 'birim-muduru', 'finans-muduru', 'genel-mudur-yardimcisi', 'genel-mudur', 'yonetim-kurulu')),
  eylem text NOT NULL CHECK (eylem IN ('hazirlar', 'gorus', 'onaylar', 'birinci-imza', 'metin')),
  -- Boş sınır sınırsız demektir; sıfır ya da eksi sınır yoktur.
  ust_sinir numeric(18, 2),
  vekil text CHECK (vekil IN ('diger-sef', 'birim-sefi', 'diger-mudur', 'muhasebe-muduru', 'genel-mudur-yardimcisi', 'genel-mudur', 'yok')),
  vekil_siniri numeric(18, 2),
  metin text CHECK (btrim(metin) <> ''),
  alt_metin text CHECK (btrim(alt_metin) <> ''),
  birlikte boolean NOT NULL DEFAULT false,
  CONSTRAINT imza_yetkisi_hucresi_rol_tekil UNIQUE (is_id, rol),
  CONSTRAINT imza_yetkisi_hucresi_sinir CHECK (ust_sinir IS NULL OR (ust_sinir > 0 AND eylem = 'onaylar')),
  CONSTRAINT imza_yetkisi_hucresi_vekil CHECK (vekil IS NULL OR eylem IN ('onaylar', 'birinci-imza')),
  CONSTRAINT imza_yetkisi_hucresi_vekil_siniri
    CHECK (vekil_siniri IS NULL OR (vekil_siniri > 0 AND eylem = 'onaylar' AND vekil IS NOT NULL AND vekil <> 'yok')),
  CONSTRAINT imza_yetkisi_hucresi_metin CHECK (eylem <> 'metin' OR metin IS NOT NULL),
  CONSTRAINT imza_yetkisi_hucresi_birlikte CHECK (NOT birlikte OR eylem = 'metin')
);

CREATE FUNCTION imza_yetkisi_revizyon_korumasi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.durum = 'yayinda' THEN
    RAISE EXCEPTION 'Yayımlanan imza yetkisi revizyonu değiştirilemez ve silinemez' USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER imza_yetkisi_revizyonu_degismez BEFORE UPDATE OR DELETE ON imza_yetkisi_revizyonu
  FOR EACH ROW EXECUTE FUNCTION imza_yetkisi_revizyon_korumasi();

-- FOR SHARE, satır yazılırken revizyonun başka işlemde yayımlanmasını bekletir. Üst satırın bulunmaması taslağın silinirken
-- satırlarını da götürmesidir; yayındaki silinemediği için bu yol ona açılmaz.
CREATE FUNCTION imza_yetkisi_taslak_mi(rev int) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d text;
BEGIN
  SELECT durum INTO d FROM imza_yetkisi_revizyonu WHERE id = rev FOR SHARE;
  IF d = 'yayinda' THEN
    RAISE EXCEPTION 'Yayımlanan imza yetkisi revizyonunun işleri değiştirilemez' USING ERRCODE = 'check_violation';
  END IF;
END $$;

CREATE FUNCTION imza_yetkisi_is_korumasi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM imza_yetkisi_taslak_mi(OLD.revizyon_id); END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  PERFORM imza_yetkisi_taslak_mi(NEW.revizyon_id);
  RETURN NEW;
END $$;
CREATE TRIGGER imza_yetkisi_isi_degismez BEFORE INSERT OR UPDATE OR DELETE ON imza_yetkisi_isi
  FOR EACH ROW EXECUTE FUNCTION imza_yetkisi_is_korumasi();

CREATE FUNCTION imza_yetkisi_hucre_korumasi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM imza_yetkisi_taslak_mi((SELECT revizyon_id FROM imza_yetkisi_isi WHERE id = OLD.is_id)); END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  PERFORM imza_yetkisi_taslak_mi((SELECT revizyon_id FROM imza_yetkisi_isi WHERE id = NEW.is_id));
  RETURN NEW;
END $$;
CREATE TRIGGER imza_yetkisi_hucresi_degismez BEFORE INSERT OR UPDATE OR DELETE ON imza_yetkisi_hucresi
  FOR EACH ROW EXECUTE FUNCTION imza_yetkisi_hucre_korumasi();

-- TRUNCATE satır tetikleyicisini çalıştırmaz. Üst tablolar yalnız CASCADE ile, yani bu tabloyla birlikte boşaltılabilir; üçü de burada durur.
CREATE TRIGGER imza_yetkisi_hucresi_bosaltilmaz BEFORE TRUNCATE ON imza_yetkisi_hucresi FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Bilgi sayfası herkese açıktır (4674 a); bayraklı rol satır taşımaz. Bir kerelik ekleme, var olan satıra dokunulmaz.
DO $$
DECLARE n int;
BEGIN
  INSERT INTO rol_islemi (rol_id, islem)
  SELECT id, 'sayfa.imza-yetkileri' FROM rol WHERE NOT yonetici
  ON CONFLICT (rol_id, islem) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE NOTICE 'imza_yetkileri: % role sayfa.imza-yetkileri eklendi.', n;
END $$;
