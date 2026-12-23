-- 4881 D2b: iç denetim programda planlanır, başlar, soru soru cevaplanır, biter ya da iptal edilir. Yalnız yeni tablo ekler;
-- var olan denetim kaydına (denetim_hazirlik_belge) dokunulmaz.

CREATE TABLE denetim_hazirlik_denetim (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  yil int NOT NULL CONSTRAINT denetim_hazirlik_denetim_yil CHECK (yil BETWEEN 2020 AND 2199),
  sira int NOT NULL CONSTRAINT denetim_hazirlik_denetim_sira CHECK (sira >= 1),
  departman_no int NOT NULL CONSTRAINT denetim_hazirlik_denetim_departman REFERENCES ik_departman (no),
  -- Başlarken yazılır: bölümün adı sonradan değişse de rapor denetim günündeki adı gösterir.
  departman_ad text,
  liste_id int NOT NULL CONSTRAINT denetim_hazirlik_denetim_liste REFERENCES denetim_hazirlik_soru_listesi (id),
  soru_surumu_id int CONSTRAINT denetim_hazirlik_denetim_soru_surumu REFERENCES denetim_hazirlik_soru_surumu (id),
  denetci_id int NOT NULL CONSTRAINT denetim_hazirlik_denetim_denetci REFERENCES kisi (id),
  plan_tarihi date NOT NULL,
  durum text NOT NULL DEFAULT 'planli' CONSTRAINT denetim_hazirlik_denetim_durum CHECK (durum IN ('planli', 'suruyor', 'bitti', 'iptal')),
  baslama timestamptz,
  bitis timestamptz,
  bitiren_id int CONSTRAINT denetim_hazirlik_denetim_bitiren REFERENCES kisi (id),
  iptal_nedeni text CONSTRAINT denetim_hazirlik_denetim_iptal_nedeni CHECK (btrim(iptal_nedeni) <> '' AND length(iptal_nedeni) <= 500),
  iptal timestamptz,
  iptal_eden_id int CONSTRAINT denetim_hazirlik_denetim_iptal_eden REFERENCES kisi (id),
  olusturan_id int NOT NULL CONSTRAINT denetim_hazirlik_denetim_olusturan REFERENCES kisi (id),
  olusturma timestamptz NOT NULL DEFAULT now(),
  surum int NOT NULL DEFAULT 1 CONSTRAINT denetim_hazirlik_denetim_surum CHECK (surum >= 1),
  CONSTRAINT denetim_hazirlik_denetim_no_tek UNIQUE (yil, sira),
  CONSTRAINT denetim_hazirlik_denetim_baslama_butun CHECK (
    (baslama IS NULL) = (soru_surumu_id IS NULL) AND (baslama IS NULL) = (departman_ad IS NULL)
    AND (durum <> 'planli' OR baslama IS NULL) AND (durum NOT IN ('suruyor', 'bitti') OR baslama IS NOT NULL)
  ),
  CONSTRAINT denetim_hazirlik_denetim_bitis_butun CHECK ((durum = 'bitti') = (bitis IS NOT NULL) AND (bitis IS NULL) = (bitiren_id IS NULL)),
  CONSTRAINT denetim_hazirlik_denetim_iptal_butun CHECK (
    (durum = 'iptal') = (iptal IS NOT NULL) AND (iptal IS NULL) = (iptal_eden_id IS NULL) AND (iptal IS NULL) = (iptal_nedeni IS NULL)
  )
);
CREATE INDEX denetim_hazirlik_denetim_plan ON denetim_hazirlik_denetim (plan_tarihi);
CREATE TRIGGER denetim_hazirlik_denetim_degisiklik AFTER INSERT OR UPDATE OR DELETE ON denetim_hazirlik_denetim
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'olusturan_id', 'olusturma');

CREATE TABLE denetim_hazirlik_cevap (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  denetim_id int NOT NULL CONSTRAINT denetim_hazirlik_cevap_denetim REFERENCES denetim_hazirlik_denetim (id),
  soru_id int NOT NULL CONSTRAINT denetim_hazirlik_cevap_soru REFERENCES denetim_hazirlik_soru (id),
  sonuc text NOT NULL CONSTRAINT denetim_hazirlik_cevap_sonuc CHECK (sonuc IN ('uygun', 'uygun_degil', 'gozlem', 'bakilmadi')),
  gorulen text CONSTRAINT denetim_hazirlik_cevap_gorulen CHECK (btrim(gorulen) <> '' AND length(gorulen) <= 2000),
  bakilmama_nedeni text CONSTRAINT denetim_hazirlik_cevap_neden CHECK (btrim(bakilmama_nedeni) <> '' AND length(bakilmama_nedeni) <= 500),
  sorumlu_id int CONSTRAINT denetim_hazirlik_cevap_sorumlu REFERENCES kisi (id),
  takip_tarihi date,
  seviye text CONSTRAINT denetim_hazirlik_cevap_seviye CHECK (seviye IN ('minor', 'major')),
  cevaplayan_id int NOT NULL CONSTRAINT denetim_hazirlik_cevap_cevaplayan REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  surum int NOT NULL DEFAULT 1 CONSTRAINT denetim_hazirlik_cevap_surum CHECK (surum >= 1),
  CONSTRAINT denetim_hazirlik_cevap_tek UNIQUE (denetim_id, soru_id),
  CONSTRAINT denetim_hazirlik_cevap_gorulen_dolu CHECK (sonuc NOT IN ('uygun_degil', 'gozlem') OR gorulen IS NOT NULL),
  -- İki yönlü: yalnız "uygun değil" bulgu bilgisi taşır, sonuç değişince bilgi de kalkar.
  CONSTRAINT denetim_hazirlik_cevap_bulgu_butun CHECK (
    (sonuc = 'uygun_degil') = (sorumlu_id IS NOT NULL) AND (sonuc = 'uygun_degil') = (takip_tarihi IS NOT NULL) AND (sonuc = 'uygun_degil') = (seviye IS NOT NULL)
  ),
  CONSTRAINT denetim_hazirlik_cevap_neden_butun CHECK ((sonuc = 'bakilmadi') = (bakilmama_nedeni IS NOT NULL))
);
CREATE TRIGGER denetim_hazirlik_cevap_degisiklik AFTER INSERT OR UPDATE OR DELETE ON denetim_hazirlik_cevap
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum');

-- Fotoğrafın içeriği dosya deposundadır; hangi cevaba ait olduğu burada durur ki bitmiş denetimin fotoğrafı da değişmesin.
CREATE TABLE denetim_hazirlik_cevap_fotografi (
  cevap_id int NOT NULL CONSTRAINT denetim_hazirlik_cevap_fotografi_cevap REFERENCES denetim_hazirlik_cevap (id),
  ozet text NOT NULL CONSTRAINT denetim_hazirlik_cevap_fotografi_ozet CHECK (ozet ~ '^[0-9a-f]{64}$'),
  ad text NOT NULL,
  ekleyen_id int NOT NULL CONSTRAINT denetim_hazirlik_cevap_fotografi_ekleyen REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cevap_id, ozet)
);
CREATE TRIGGER denetim_hazirlik_cevap_fotografi_degisiklik AFTER INSERT OR UPDATE OR DELETE ON denetim_hazirlik_cevap_fotografi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('cevap_id,ozet');

-- Denetim planlı, sürüyor, bitti sırasıyla ilerler; biten ve iptal edilen satır bir daha değişmez, hiçbiri silinmez.
CREATE FUNCTION denetim_hazirlik_denetim_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.durum IN ('bitti', 'iptal') THEN
    RAISE EXCEPTION 'Biten ya da iptal edilen denetim değiştirilemez, denetim silinemez (denetim %).', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id <> OLD.id OR NEW.yil <> OLD.yil OR NEW.sira <> OLD.sira OR (OLD.durum = 'suruyor' AND NEW.durum = 'planli') OR (OLD.durum = 'planli' AND NEW.durum = 'bitti')
    OR (OLD.durum = 'suruyor' AND (NEW.departman_no, NEW.departman_ad, NEW.liste_id, NEW.soru_surumu_id, NEW.baslama)
      IS DISTINCT FROM (OLD.departman_no, OLD.departman_ad, OLD.liste_id, OLD.soru_surumu_id, OLD.baslama)) THEN
    RAISE EXCEPTION 'Süren denetimin bölümü ve soruları değiştirilemez (denetim %).', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.durum = 'planli' AND NEW.durum = 'suruyor' AND NOT EXISTS (
    SELECT 1 FROM denetim_hazirlik_soru_surumu v JOIN denetim_hazirlik_soru s ON s.surum_id = v.id
     WHERE v.id = NEW.soru_surumu_id AND v.liste_id = NEW.liste_id AND v.durum <> 'taslak'
  ) THEN
    RAISE EXCEPTION 'Denetim yayımlanmış soruyla başlar (denetim %).', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.durum = 'bitti' AND EXISTS (
    SELECT 1 FROM denetim_hazirlik_soru s WHERE s.surum_id = NEW.soru_surumu_id
       AND NOT EXISTS (SELECT 1 FROM denetim_hazirlik_cevap c WHERE c.denetim_id = NEW.id AND c.soru_id = s.id)
  ) THEN
    RAISE EXCEPTION 'Cevapsız soru varken denetim bitmez (denetim %).', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER denetim_hazirlik_denetim_kilit BEFORE UPDATE OR DELETE ON denetim_hazirlik_denetim
  FOR EACH ROW EXECUTE FUNCTION denetim_hazirlik_denetim_kilidi();

-- Cevap yalnız süren denetimde ve o denetimin sorusuna yazılır. Denetim satırı paylaşımlı kilitlenir: bitirme ile yarışan cevap araya giremez.
CREATE FUNCTION denetim_hazirlik_cevap_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  surum_no int;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Denetim cevabı silinemez (cevap %).', OLD.id USING ERRCODE = 'check_violation'; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.denetim_id <> OLD.denetim_id OR NEW.soru_id <> OLD.soru_id) THEN
    RAISE EXCEPTION 'Cevabın denetimi ve sorusu değiştirilemez (cevap %).', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  SELECT soru_surumu_id INTO surum_no FROM denetim_hazirlik_denetim WHERE id = NEW.denetim_id AND durum = 'suruyor' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cevap yalnız süren denetime yazılır (denetim %).', NEW.denetim_id USING ERRCODE = 'check_violation'; END IF;
  PERFORM 1 FROM denetim_hazirlik_soru WHERE id = NEW.soru_id AND surum_id = surum_no;
  IF NOT FOUND THEN RAISE EXCEPTION 'Soru bu denetimin sorusu değil (denetim %).', NEW.denetim_id USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER denetim_hazirlik_cevap_kilit BEFORE INSERT OR UPDATE OR DELETE ON denetim_hazirlik_cevap
  FOR EACH ROW EXECUTE FUNCTION denetim_hazirlik_cevap_kilidi();

CREATE FUNCTION denetim_hazirlik_cevap_fotografi_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  aranan int := CASE WHEN TG_OP = 'DELETE' THEN OLD.cevap_id ELSE NEW.cevap_id END;
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Fotoğraf bağı değiştirilemez (cevap %).', OLD.cevap_id USING ERRCODE = 'check_violation'; END IF;
  PERFORM 1 FROM denetim_hazirlik_denetim d JOIN denetim_hazirlik_cevap c ON c.denetim_id = d.id WHERE c.id = aranan AND d.durum = 'suruyor' FOR SHARE OF d;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fotoğraf yalnız süren denetimde eklenir ya da kaldırılır (cevap %).', aranan USING ERRCODE = 'check_violation'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER denetim_hazirlik_cevap_fotografi_kilit BEFORE INSERT OR UPDATE OR DELETE ON denetim_hazirlik_cevap_fotografi
  FOR EACH ROW EXECUTE FUNCTION denetim_hazirlik_cevap_fotografi_kilidi();

CREATE TRIGGER denetim_hazirlik_denetim_bosaltilmaz BEFORE TRUNCATE ON denetim_hazirlik_denetim
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER denetim_hazirlik_cevap_bosaltilmaz BEFORE TRUNCATE ON denetim_hazirlik_cevap
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER denetim_hazirlik_cevap_fotografi_bosaltilmaz BEFORE TRUNCATE ON denetim_hazirlik_cevap_fotografi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
