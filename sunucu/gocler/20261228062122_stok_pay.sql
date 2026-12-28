-- 5247 (ADR 0036): yarı mamulün hangi işin olduğu satır satır yazılır; bugün her okumada yeniden hesaplanıyor. Bu göç yalnız ekler: var olan satır
-- değişmez, hiçbir ekran ve sınır bu tabloları okumaz. Hâli yazılmayan stok (hammadde) kapsam dışıdır.
-- İşe yabancı anahtar konmaz (stok_pay, stok_pay_devri, stok_pay_acilis_satiri): anahtar, başka işin payına yazarken o işin satırını kilitlerdi; sayım
-- kendi işini kilitli tuttuğu için iki sayım birbirini beklerdi. Silinen işin adıyla kalan satırı gece denetimi listeler.

-- Malzemenin kaydı ne zaman, hangi harekette başladı. Açık satırı olmayan malzemede pay yazılmaz ve okunmaz. Malzemesi boş tek açık satır kaydın bütünüyle
-- açık olduğunu söyler: tetik ayarlar modülünün tablosunu okumaz.
CREATE TABLE stok_pay_acilis (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  malzeme_id integer REFERENCES malzeme_katalog_karti (no),
  acilis timestamptz NOT NULL DEFAULT clock_timestamp(),
  son_hareket_id bigint,
  son_devir_id bigint,
  satir_sayisi int NOT NULL DEFAULT 0,
  sahipsiz_sayisi int NOT NULL DEFAULT 0,
  eksi_sayisi int NOT NULL DEFAULT 0,
  kapanis timestamptz,
  kapanis_nedeni text CONSTRAINT stok_pay_acilis_kapanis_nedeni CHECK (kapanis_nedeni IN ('ayar', 'hata', 'kilit', 'silme', 'eski-geri-alma')),
  -- Hatayla kapanan kaydın nedeni: takıldığı kısıt ya da hesabın iletisi.
  kapanis_ayrintisi text,
  CONSTRAINT stok_pay_acilis_kapanis_butun CHECK ((kapanis IS NULL) = (kapanis_nedeni IS NULL))
);
CREATE UNIQUE INDEX stok_pay_acilis_tek_acik ON stok_pay_acilis (malzeme_id) NULLS NOT DISTINCT WHERE kapanis IS NULL;
CREATE INDEX stok_pay_acilis_malzeme_idx ON stok_pay_acilis (malzeme_id, id);

CREATE TABLE stok_pay (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  malzeme_id integer NOT NULL REFERENCES malzeme_katalog_karti (no),
  konum_id int NOT NULL REFERENCES stok_konum,
  parti_id bigint,
  statu_id int NOT NULL REFERENCES recete_rota_statu (id),
  kalite_durumu text NOT NULL,
  uretim_emri_id int,
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_pay_sifir_degil CHECK (miktar <> 0),
  CONSTRAINT stok_pay_tek UNIQUE NULLS NOT DISTINCT (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, uretim_emri_id)
);
CREATE INDEX stok_pay_emir_idx ON stok_pay (uretim_emri_id);
CREATE INDEX stok_pay_malzeme_idx ON stok_pay (malzeme_id, statu_id);

-- Açılışın yazdığı satırlar durur: açılış, hareketler ve devirler toplandığında özet çıkar.
CREATE TABLE stok_pay_acilis_satiri (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  acilis_id int NOT NULL REFERENCES stok_pay_acilis,
  konum_id int NOT NULL REFERENCES stok_konum,
  parti_id bigint,
  statu_id int NOT NULL REFERENCES recete_rota_statu (id),
  kalite_durumu text NOT NULL,
  uretim_emri_id int,
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_pay_acilis_satiri_sifir_degil CHECK (miktar <> 0)
);
CREATE INDEX stok_pay_acilis_satiri_acilis_idx ON stok_pay_acilis_satiri (acilis_id);
CREATE INDEX stok_pay_acilis_satiri_emir_idx ON stok_pay_acilis_satiri (uretim_emri_id);

-- Parça yerinde kalıp sahibi değişince yazılır; boş iş sahipsiz demektir. Bir devir parça parça geri alınabilir: dönen, geri alan satırların toplamıdır.
CREATE TABLE stok_pay_devri (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  acilis_id int NOT NULL REFERENCES stok_pay_acilis,
  malzeme_id integer NOT NULL REFERENCES malzeme_katalog_karti (no),
  konum_id int NOT NULL REFERENCES stok_konum,
  parti_id bigint,
  statu_id int NOT NULL REFERENCES recete_rota_statu (id),
  kalite_durumu text NOT NULL,
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_pay_devri_miktar_pozitif CHECK (miktar > 0),
  eski_emir_id int,
  yeni_emir_id int,
  neden text NOT NULL CONSTRAINT stok_pay_devri_nedeni CHECK (neden IN (
    'ayir', 'kaldir', 'bol', 'ustten', 'kardes', 'karar', 'kol-iptal', 'birles', 'dagit', 'adet', 'artan', 'bagla', 'kendi', 'hatali', 'kapanis', 'alma', 'tasima', 'takas', 'gec-takas', 'eksi', 'geri')),
  hareket_id bigint REFERENCES stok_hareketi (id),
  geri_alinan_id bigint REFERENCES stok_pay_devri (id),
  kisi_id int REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stok_pay_devri_iki_is CHECK (eski_emir_id IS DISTINCT FROM yeni_emir_id)
);
CREATE INDEX stok_pay_devri_acilis_idx ON stok_pay_devri (acilis_id);
CREATE INDEX stok_pay_devri_hareket_idx ON stok_pay_devri (hareket_id);
CREATE INDEX stok_pay_devri_geri_idx ON stok_pay_devri (geri_alinan_id);

CREATE TRIGGER stok_pay_devri_degismez BEFORE UPDATE OR DELETE ON stok_pay_devri FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_pay_devri_bosaltilmaz BEFORE TRUNCATE ON stok_pay_devri FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_pay_acilis_satiri_degismez BEFORE UPDATE OR DELETE ON stok_pay_acilis_satiri FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_pay_acilis_satiri_bosaltilmaz BEFORE TRUNCATE ON stok_pay_acilis_satiri FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Payı değiştiren tek yer. Sıfıra inen satır silinir.
CREATE FUNCTION stok_pay_ekle(p_malzeme integer, p_konum int, p_parti bigint, p_statu int, p_kalite text, p_emir int, p_fark numeric)
RETURNS void LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE v_id bigint; v_miktar numeric;
BEGIN
  IF p_statu IS NULL OR p_fark = 0 THEN RETURN; END IF;
  LOOP
    SELECT id, miktar INTO v_id, v_miktar FROM stok_pay
     WHERE malzeme_id = p_malzeme AND konum_id = p_konum AND parti_id IS NOT DISTINCT FROM p_parti AND statu_id = p_statu
       AND kalite_durumu = p_kalite AND uretim_emri_id IS NOT DISTINCT FROM p_emir FOR UPDATE;
    IF NOT FOUND THEN
      INSERT INTO stok_pay (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, uretim_emri_id, miktar)
        VALUES (p_malzeme, p_konum, p_parti, p_statu, p_kalite, p_emir, p_fark) ON CONFLICT ON CONSTRAINT stok_pay_tek DO NOTHING;
      EXIT WHEN FOUND;
      CONTINUE;
    END IF;
    IF v_miktar + p_fark = 0 THEN DELETE FROM stok_pay WHERE id = v_id; ELSE UPDATE stok_pay SET miktar = v_miktar + p_fark WHERE id = v_id; END IF;
    EXIT;
  END LOOP;
END $$;

-- Hareket kaynağın payını azaltır, hedefinkini artırır: hareketin işi adına, iş yazılmamışsa lotun işi adına, o da yoksa sahipsiz. Kendi payından fazlasını
-- alan harekette payın kimden geldiği burada bulunmaz; uygulama hareketin ardından devir yazar.
CREATE FUNCTION stok_pay_hareketten() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE v_sahip int; v_acik boolean; v_gecmis boolean; v_kisit text;
BEGIN
  IF NEW.kaynak_statu_id IS NULL AND NEW.hedef_statu_id IS NULL THEN RETURN NULL; END IF;
  SELECT true INTO v_acik FROM stok_pay_acilis WHERE malzeme_id = NEW.malzeme_id AND kapanis IS NULL;
  IF v_acik IS NULL THEN
    -- Hâli yazılan ilk hareketi bu olan malzeme boş açılır. Geçmişi olan malzemeyi yalnız gece açılışı açar. Açılış ile geçmişe tek sorguda bakılır:
    -- ayrı bakılırsa arada biten ilk hareketin geçmişi görülür, yazdığı açılış görülmez ve bu hareketin payı yazılmaz.
    SELECT EXISTS (SELECT 1 FROM stok_pay_acilis WHERE malzeme_id = NEW.malzeme_id AND kapanis IS NULL),
           EXISTS (SELECT 1 FROM stok_hareketi WHERE malzeme_id = NEW.malzeme_id AND id <> NEW.id AND (kaynak_statu_id IS NOT NULL OR hedef_statu_id IS NOT NULL))
           OR EXISTS (SELECT 1 FROM stok_rezerve WHERE malzeme_id = NEW.malzeme_id AND statu_id IS NOT NULL)
           OR EXISTS (SELECT 1 FROM stok_pay_acilis WHERE malzeme_id = NEW.malzeme_id AND kapanis IS NOT NULL) INTO v_acik, v_gecmis;
    IF NOT v_acik THEN
      IF v_gecmis THEN RETURN NULL; END IF;
      -- Kayıt aynı anda kapatılırsa kapalıyken açık malzeme kalmasın.
      PERFORM 1 FROM stok_pay_acilis WHERE malzeme_id IS NULL AND kapanis IS NULL FOR SHARE;
      IF NOT FOUND THEN RETURN NULL; END IF;
      INSERT INTO stok_pay_acilis (malzeme_id) VALUES (NEW.malzeme_id) ON CONFLICT (malzeme_id) WHERE kapanis IS NULL DO NOTHING;
    END IF;
  END IF;
  v_sahip := COALESCE(NEW.uretim_emri_id, (SELECT p.uretim_emri_id FROM stok_parti p WHERE p.id = NEW.parti_id));
  BEGIN
    IF NEW.kaynak_konum_id IS NOT NULL THEN
      PERFORM stok_pay_ekle(NEW.malzeme_id, NEW.kaynak_konum_id, NEW.parti_id, NEW.kaynak_statu_id, COALESCE(NEW.kaynak_kalite_durumu, 'serbest'), v_sahip, -NEW.miktar);
    END IF;
    IF NEW.hedef_konum_id IS NOT NULL THEN
      PERFORM stok_pay_ekle(NEW.malzeme_id, NEW.hedef_konum_id, COALESCE(NEW.hedef_parti_id, NEW.parti_id), NEW.hedef_statu_id, COALESCE(NEW.hedef_kalite_durumu, 'serbest'), v_sahip, NEW.miktar);
    END IF;
  -- Kayıt sayımı durdurmaz: kısıt ihlalinde malzemenin kaydı kapanır. Kilitlenme, süre aşımı ve iptal yutulmaz.
  EXCEPTION WHEN integrity_constraint_violation THEN
    GET STACKED DIAGNOSTICS v_kisit = CONSTRAINT_NAME;
    PERFORM stok_pay_kapat(NEW.malzeme_id, 'hata', v_kisit);
  END;
  RETURN NULL;
END $$;
CREATE TRIGGER stok_hareketi_pay AFTER INSERT ON stok_hareketi FOR EACH ROW EXECUTE FUNCTION stok_pay_hareketten();

-- Arada kapanan malzemenin payı okunmaz; devri de yazılmaz.
CREATE FUNCTION stok_pay_devirden() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM stok_pay_acilis WHERE id = NEW.acilis_id AND malzeme_id = NEW.malzeme_id) THEN
    RAISE EXCEPTION 'Pay devri başka malzemenin açılışına yazılamaz.' USING ERRCODE = 'check_violation', CONSTRAINT = 'stok_pay_devri_acilisi';
  END IF;
  IF EXISTS (SELECT 1 FROM stok_pay_acilis WHERE id = NEW.acilis_id AND kapanis IS NOT NULL) THEN RETURN NULL; END IF;
  PERFORM stok_pay_ekle(NEW.malzeme_id, NEW.konum_id, NEW.parti_id, NEW.statu_id, NEW.kalite_durumu, NEW.eski_emir_id, -NEW.miktar);
  PERFORM stok_pay_ekle(NEW.malzeme_id, NEW.konum_id, NEW.parti_id, NEW.statu_id, NEW.kalite_durumu, NEW.yeni_emir_id, NEW.miktar);
  RETURN NULL;
END $$;
CREATE TRIGGER stok_pay_devri_isle AFTER INSERT ON stok_pay_devri FOR EACH ROW EXECUTE FUNCTION stok_pay_devirden();

-- Hareket yalnız seçilen işi silerken silinir; ekleme tetiği o yolda çalışmaz. Malzemenin kaydı aynı işlemde kapanır, gece yeniden açılır.
CREATE FUNCTION stok_pay_hareket_silindi() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
  UPDATE stok_pay_acilis a SET kapanis = clock_timestamp(), kapanis_nedeni = 'silme'
   WHERE a.kapanis IS NULL AND a.malzeme_id IN (SELECT s.malzeme_id FROM silinen s WHERE s.kaynak_statu_id IS NOT NULL OR s.hedef_statu_id IS NOT NULL);
  RETURN NULL;
END $$;
CREATE TRIGGER stok_hareketi_pay_silindi AFTER DELETE ON stok_hareketi REFERENCING OLD TABLE AS silinen FOR EACH STATEMENT EXECUTE FUNCTION stok_pay_hareket_silindi();

-- Stok tabloları beklemeden, sayımların yazmasını durduracak biçimde kilitlenir. Devir tablosu da: bitmemiş devir varken açılan kayıt, o devir bitince
-- toplamı tutmazdı.
CREATE FUNCTION stok_pay_ac_kilidi() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
  LOCK TABLE stok_hareketi, stok_bakiye, stok_rezerve, stok_artan_devri, stok_pay_devri IN SHARE MODE NOWAIT;
END $$;

-- Açılışı yazan tek yer. Satırları uygulama hesaplar: [{konumId, partiId, statuId, kaliteDurumu, uretimEmriId, miktar}]. Tablolar beklemeden kilitlenir;
-- hareket tablosu kilitlenmezse başlamış ama bitmemiş hareket kaçardı. Şart tutmazsa bütünü reddedilir.
CREATE FUNCTION stok_pay_ac(p_malzeme integer, p_satirlar jsonb) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE v_acilis int; v_fark text;
BEGIN
  PERFORM 1 FROM stok_pay_acilis WHERE malzeme_id IS NULL AND kapanis IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Parça sahibi kaydı kapalı.' USING ERRCODE = 'check_violation', CONSTRAINT = 'stok_pay_ac_kapali'; END IF;
  PERFORM stok_pay_ac_kilidi();
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_satirlar) AS s("konumId" int, "statuId" int, "kaliteDurumu" text, miktar numeric)
              WHERE s."konumId" IS NULL OR s."statuId" IS NULL OR s."kaliteDurumu" IS NULL OR s.miktar IS NULL) THEN
    RAISE EXCEPTION 'Açılış satırında yer, hâl, kalite ya da miktar boş.' USING ERRCODE = 'check_violation', CONSTRAINT = 'stok_pay_ac_bos_alan';
  END IF;
  -- Bakiye satırı sıfıra inince silinir: orada yan yana duran artı ile eksinin toplamı sıfır olmalıdır.
  SELECT format('konum %s, lot %s, hâl %s, %s: bakiye %s, paylar %s', f.konum_id, COALESCE(f.parti_id::text, '-'), f.statu_id, f.kalite_durumu, f.bakiye, f.pay) INTO v_fark
    FROM (SELECT konum_id, parti_id, statu_id, kalite_durumu, sum(b) AS bakiye, sum(p) AS pay
            FROM (SELECT konum_id, parti_id, statu_id, kalite_durumu, miktar AS b, 0::numeric AS p FROM stok_bakiye WHERE malzeme_id = p_malzeme AND statu_id IS NOT NULL
                  UNION ALL
                  SELECT s."konumId", s."partiId", s."statuId", s."kaliteDurumu", 0, s.miktar
                    FROM jsonb_to_recordset(p_satirlar) AS s("konumId" int, "partiId" bigint, "statuId" int, "kaliteDurumu" text, miktar numeric)) x
           GROUP BY 1, 2, 3, 4 HAVING sum(b) <> sum(p)) f LIMIT 1;
  IF v_fark IS NOT NULL THEN
    RAISE EXCEPTION 'Açılışta payların toplamı bakiyeyi tutmuyor (malzeme %): %', p_malzeme, v_fark USING ERRCODE = 'check_violation', CONSTRAINT = 'stok_pay_ac_toplam';
  END IF;
  -- Başka açık açılış varsa stok_pay_acilis_tek_acik reddeder.
  INSERT INTO stok_pay_acilis (malzeme_id, son_hareket_id, son_devir_id, satir_sayisi, sahipsiz_sayisi, eksi_sayisi)
    SELECT p_malzeme, (SELECT max(id) FROM stok_hareketi WHERE malzeme_id = p_malzeme), (SELECT max(id) FROM stok_pay_devri WHERE malzeme_id = p_malzeme),
           count(*), count(*) FILTER (WHERE s."uretimEmriId" IS NULL), count(*) FILTER (WHERE s.miktar < 0)
      FROM jsonb_to_recordset(p_satirlar) AS s("uretimEmriId" int, miktar numeric)
    RETURNING id INTO v_acilis;
  DELETE FROM stok_pay WHERE malzeme_id = p_malzeme;
  INSERT INTO stok_pay_acilis_satiri (acilis_id, konum_id, parti_id, statu_id, kalite_durumu, uretim_emri_id, miktar)
    SELECT v_acilis, s."konumId", s."partiId", s."statuId", s."kaliteDurumu", s."uretimEmriId", s.miktar
      FROM jsonb_to_recordset(p_satirlar) AS s("konumId" int, "partiId" bigint, "statuId" int, "kaliteDurumu" text, "uretimEmriId" int, miktar numeric);
  INSERT INTO stok_pay (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, uretim_emri_id, miktar)
    SELECT p_malzeme, konum_id, parti_id, statu_id, kalite_durumu, uretim_emri_id, miktar FROM stok_pay_acilis_satiri WHERE acilis_id = v_acilis;
  RETURN v_acilis;
END $$;

-- Hareketin dokunmadığı yerlerin payını beklemeden kilitler; uygulama kullanıcısı paya yazamadığı için kendisi kilitleyemez.
CREATE FUNCTION stok_pay_kilitle(p_malzeme integer, p_konumlar int[], p_partiler bigint[], p_statuler int[], p_kaliteler text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM 1 FROM stok_pay p JOIN unnest(p_konumlar, p_partiler, p_statuler, p_kaliteler) AS y(k, l, s, q)
      ON p.konum_id = y.k AND p.parti_id IS NOT DISTINCT FROM y.l AND p.statu_id = y.s AND p.kalite_durumu = y.q
   WHERE p.malzeme_id = p_malzeme ORDER BY p.id FOR UPDATE OF p NOWAIT;
END $$;

-- Malzemenin kaydını kapatır; beklemez. Kilit FOR UPDATE değildir: bitmemiş devir açılışa yabancı anahtarla bağlıdır, sıradan sayım sürerken alınamazdı.
-- Alınamıyorsa başka işlem zaten kapatıyordur: false döner.
CREATE FUNCTION stok_pay_kapat(p_malzeme integer, p_neden text, p_ayrinti text DEFAULT NULL) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
  IF p_malzeme IS NULL THEN RAISE EXCEPTION 'Malzeme boş olamaz.' USING ERRCODE = 'check_violation', CONSTRAINT = 'stok_pay_kapat_malzeme'; END IF;
  PERFORM 1 FROM stok_pay_acilis WHERE malzeme_id = p_malzeme AND kapanis IS NULL FOR NO KEY UPDATE NOWAIT;
  UPDATE stok_pay_acilis SET kapanis = clock_timestamp(), kapanis_nedeni = p_neden, kapanis_ayrintisi = left(p_ayrinti, 300) WHERE malzeme_id = p_malzeme AND kapanis IS NULL;
  RETURN FOUND;
EXCEPTION WHEN lock_not_available THEN RETURN false;
END $$;

-- Kaydı bütünüyle açar ya da kapatır (ayar stok.parca-sahibi). Açınca yalnız durum satırı kurulur, malzemeleri gece işi açar.
CREATE FUNCTION stok_pay_durum(p_acik boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
  IF p_acik THEN
    INSERT INTO stok_pay_acilis (malzeme_id) VALUES (NULL) ON CONFLICT (malzeme_id) WHERE kapanis IS NULL DO NOTHING;
  ELSE
    -- Önce durum satırı: süren ilk hareket onu paylaşımlı kilitler, bitmesi beklenir.
    UPDATE stok_pay_acilis SET kapanis = clock_timestamp(), kapanis_nedeni = 'ayar' WHERE malzeme_id IS NULL AND kapanis IS NULL;
    UPDATE stok_pay_acilis SET kapanis = clock_timestamp(), kapanis_nedeni = 'ayar' WHERE kapanis IS NULL;
  END IF;
  RETURN p_acik;
END $$;

-- Yeni tabloda uygulama kullanıcısı kendiliğinden tam yetkilidir; yazma yolu yalnız tetikler ve üstteki işlevlerdir.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT DISTINCT grantee, table_name FROM information_schema.role_table_grants
           WHERE table_schema = current_schema() AND table_name IN ('stok_pay', 'stok_pay_devri', 'stok_pay_acilis', 'stok_pay_acilis_satiri') AND grantee <> current_user LOOP
    EXECUTE format('REVOKE ALL ON %I FROM %I', r.table_name, r.grantee);
    EXECUTE format('GRANT SELECT%s ON %I TO %I', CASE WHEN r.table_name = 'stok_pay_devri' THEN ', INSERT' ELSE '' END, r.table_name, r.grantee);
  END LOOP;
END $$;
