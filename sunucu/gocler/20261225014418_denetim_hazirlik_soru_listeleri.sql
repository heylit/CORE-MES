-- 4881 D2a: iç denetimin soru listeleri. Yayımlanan sürüm değişmez; denetim hangi sorularla yapıldıysa rapor o sorularla okunur.
-- Yalnız yeni tablo ekler. Soru metni göçe girmez, listeler boş başlar.

CREATE TABLE denetim_hazirlik_soru_listesi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ad text NOT NULL CONSTRAINT denetim_hazirlik_soru_listesi_ad_dolu CHECK (btrim(ad) <> '' AND length(ad) <= 120),
  -- Boş: liste tek bölüme bağlı değil.
  departman_no int CONSTRAINT denetim_hazirlik_soru_listesi_departman REFERENCES ik_departman (no),
  aktif boolean NOT NULL DEFAULT true,
  olusturan_id int NOT NULL CONSTRAINT denetim_hazirlik_soru_listesi_olusturan REFERENCES kisi (id),
  olusturma timestamptz NOT NULL DEFAULT now(),
  surum int NOT NULL DEFAULT 1 CONSTRAINT denetim_hazirlik_soru_listesi_surum CHECK (surum >= 1)
);
CREATE UNIQUE INDEX denetim_hazirlik_soru_listesi_ad_tek ON denetim_hazirlik_soru_listesi (lower(translate(btrim(ad), 'IİıŞĞÜÖÇ', 'iiişğüöç')));
CREATE TRIGGER denetim_hazirlik_soru_listesi_degisiklik AFTER INSERT OR UPDATE OR DELETE ON denetim_hazirlik_soru_listesi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'olusturan_id', 'olusturma');

CREATE TABLE denetim_hazirlik_soru_surumu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  liste_id int NOT NULL CONSTRAINT denetim_hazirlik_soru_surumu_liste REFERENCES denetim_hazirlik_soru_listesi (id),
  no int NOT NULL CONSTRAINT denetim_hazirlik_soru_surumu_no CHECK (no >= 1),
  durum text NOT NULL DEFAULT 'taslak' CONSTRAINT denetim_hazirlik_soru_surumu_durum CHECK (durum IN ('taslak', 'yayinda', 'eski')),
  yayimlayan_id int CONSTRAINT denetim_hazirlik_soru_surumu_yayimlayan REFERENCES kisi (id),
  yayim timestamptz,
  CONSTRAINT denetim_hazirlik_soru_surumu_no_tek UNIQUE (liste_id, no),
  CONSTRAINT denetim_hazirlik_soru_surumu_yayim_butun CHECK (
    (durum = 'taslak' AND yayim IS NULL AND yayimlayan_id IS NULL) OR (durum <> 'taslak' AND yayim IS NOT NULL AND yayimlayan_id IS NOT NULL)
  )
);
CREATE UNIQUE INDEX denetim_hazirlik_soru_surumu_tek_taslak ON denetim_hazirlik_soru_surumu (liste_id) WHERE durum = 'taslak';
CREATE UNIQUE INDEX denetim_hazirlik_soru_surumu_tek_yayin ON denetim_hazirlik_soru_surumu (liste_id) WHERE durum = 'yayinda';

CREATE TABLE denetim_hazirlik_soru (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  surum_id int NOT NULL CONSTRAINT denetim_hazirlik_soru_surum REFERENCES denetim_hazirlik_soru_surumu (id),
  sira int NOT NULL CONSTRAINT denetim_hazirlik_soru_sira CHECK (sira >= 1),
  metin text NOT NULL CONSTRAINT denetim_hazirlik_soru_metin CHECK (btrim(metin) <> '' AND length(metin) <= 500),
  -- [{"belge": "iso9001", "madde": "8.4"}]: madde numarası sorunun sürümünde durur, standart değişince yeni sürüm yayımlanır.
  maddeler jsonb NOT NULL DEFAULT '[]' CONSTRAINT denetim_hazirlik_soru_maddeler CHECK (jsonb_typeof(maddeler) = 'array'),
  CONSTRAINT denetim_hazirlik_soru_sira_tek UNIQUE (surum_id, sira)
);

-- Sürüm yalnız ileri gider: taslak yayımlanır, yayındaki eskir. Kimliği, numarası ve yayım bilgisi sonradan değişmez.
CREATE FUNCTION denetim_hazirlik_soru_surumu_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.id = OLD.id AND NEW.liste_id = OLD.liste_id AND NEW.no = OLD.no AND (
    (OLD.durum = 'taslak' AND NEW.durum IN ('taslak', 'yayinda'))
    OR (OLD.durum = 'yayinda' AND NEW.durum = 'eski' AND NEW.yayim = OLD.yayim AND NEW.yayimlayan_id = OLD.yayimlayan_id)
  ) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' AND OLD.durum = 'taslak' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Yayımlanmış soru sürümü değiştirilemez (sürüm %).', OLD.id USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER denetim_hazirlik_soru_surumu_kilit BEFORE UPDATE OR DELETE ON denetim_hazirlik_soru_surumu
  FOR EACH ROW EXECUTE FUNCTION denetim_hazirlik_soru_surumu_kilidi();

-- Soru yalnız taslakta yazılır. Sürüm satırı paylaşımlı kilitlenir: yayımlama ile aynı anda gelen yazma yayındaki sürüme giremez.
CREATE FUNCTION denetim_hazirlik_soru_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    -- Taslak olan aranır: yayımlama bitmemişse satır hâlâ taslak görünür, kilitte beklenir ve son hâline bakılır.
    PERFORM 1 FROM denetim_hazirlik_soru_surumu WHERE id = OLD.surum_id AND durum = 'taslak' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Yayımlanmış sürümün sorusu değiştirilemez (sürüm %).', OLD.surum_id USING ERRCODE = 'check_violation'; END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    PERFORM 1 FROM denetim_hazirlik_soru_surumu WHERE id = NEW.surum_id AND durum = 'taslak' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Yayımlanmış sürüme soru eklenemez (sürüm %).', NEW.surum_id USING ERRCODE = 'check_violation'; END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER denetim_hazirlik_soru_kilit BEFORE INSERT OR UPDATE OR DELETE ON denetim_hazirlik_soru
  FOR EACH ROW EXECUTE FUNCTION denetim_hazirlik_soru_kilidi();

-- Satır tetikleyicisini atlayan toptan boşaltma da kapalıdır.
CREATE TRIGGER denetim_hazirlik_soru_surumu_bosaltilmaz BEFORE TRUNCATE ON denetim_hazirlik_soru_surumu
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER denetim_hazirlik_soru_bosaltilmaz BEFORE TRUNCATE ON denetim_hazirlik_soru
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
