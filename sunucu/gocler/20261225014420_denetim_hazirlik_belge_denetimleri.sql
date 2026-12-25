-- 4881 D2c: belge kuruluşunun denetim tarihleri ve teslim son günleri kendi tablosunda durur. Yalnız yeni tablo ekler; var olan denetim
-- kaydı (denetim_hazirlik_belge) değişmez, tarihleri yetkilinin komutuyla buraya kopyalanır.

CREATE TABLE denetim_hazirlik_belge_denetimi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  belge text NOT NULL CONSTRAINT denetim_hazirlik_belge_denetimi_belge CHECK (belge IN ('iso9001', 'as9100', 'iso27001', 'eydep')),
  tur text NOT NULL CONSTRAINT denetim_hazirlik_belge_denetimi_tur CHECK (btrim(tur) <> '' AND length(tur) <= 200),
  son_gun boolean NOT NULL,
  ust_id int CONSTRAINT denetim_hazirlik_belge_denetimi_ust REFERENCES denetim_hazirlik_belge_denetimi (id),
  baslangic date NOT NULL,
  bitis date NOT NULL,
  durum text NOT NULL DEFAULT 'planli' CONSTRAINT denetim_hazirlik_belge_denetimi_durum CHECK (durum IN ('planli', 'yapildi', 'iptal')),
  kurulus text CONSTRAINT denetim_hazirlik_belge_denetimi_kurulus CHECK (btrim(kurulus) <> '' AND length(kurulus) <= 200),
  aciklama text CONSTRAINT denetim_hazirlik_belge_denetimi_aciklama CHECK (btrim(aciklama) <> '' AND length(aciklama) <= 2000),
  sonuc text CONSTRAINT denetim_hazirlik_belge_denetimi_sonuc CHECK (btrim(sonuc) <> '' AND length(sonuc) <= 4000),
  iptal_nedeni text CONSTRAINT denetim_hazirlik_belge_denetimi_iptal_nedeni CHECK (btrim(iptal_nedeni) <> '' AND length(iptal_nedeni) <= 500),
  -- Eski kayıttan kopyalananın kimliği (profil/kayıt): ikinci kopyalama aynı tarihi yeniden yazmaz.
  kaynak_kimligi text CONSTRAINT denetim_hazirlik_belge_denetimi_kaynak_tek UNIQUE,
  olusturan_id int NOT NULL CONSTRAINT denetim_hazirlik_belge_denetimi_olusturan REFERENCES kisi (id),
  olusturma timestamptz NOT NULL DEFAULT now(),
  surum int NOT NULL DEFAULT 1 CONSTRAINT denetim_hazirlik_belge_denetimi_surum CHECK (surum >= 1),
  CONSTRAINT denetim_hazirlik_belge_denetimi_sira CHECK (bitis >= baslangic AND (NOT son_gun OR bitis = baslangic)),
  CONSTRAINT denetim_hazirlik_belge_denetimi_bag CHECK (ust_id IS NULL OR son_gun),
  CONSTRAINT denetim_hazirlik_belge_denetimi_iptal_butun CHECK ((durum = 'iptal') = (iptal_nedeni IS NOT NULL)),
  CONSTRAINT denetim_hazirlik_belge_denetimi_sonuc_butun CHECK (sonuc IS NULL OR durum = 'yapildi')
);
CREATE INDEX denetim_hazirlik_belge_denetimi_ust_no ON denetim_hazirlik_belge_denetimi (ust_id);
CREATE TRIGGER denetim_hazirlik_belge_denetimi_degisiklik AFTER INSERT OR UPDATE OR DELETE ON denetim_hazirlik_belge_denetimi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'olusturan_id', 'olusturma');

-- Silinmez; iptal son hâldir. Kaydın hangi belgeye ait olduğu ve nereden geldiği sonradan değişmez.
CREATE FUNCTION denetim_hazirlik_belge_denetimi_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.durum = 'iptal' THEN
    RAISE EXCEPTION 'Belge denetimi silinemez, iptal edilen değiştirilemez (kayıt %).', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.id, NEW.belge, NEW.son_gun, NEW.ust_id, NEW.kaynak_kimligi) IS DISTINCT FROM (OLD.id, OLD.belge, OLD.son_gun, OLD.ust_id, OLD.kaynak_kimligi) THEN
    RAISE EXCEPTION 'Belge denetiminin belgesi ve bağı değiştirilemez (kayıt %).', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER denetim_hazirlik_belge_denetimi_kilit BEFORE UPDATE OR DELETE ON denetim_hazirlik_belge_denetimi
  FOR EACH ROW EXECUTE FUNCTION denetim_hazirlik_belge_denetimi_kilidi();
CREATE TRIGGER denetim_hazirlik_belge_denetimi_bosaltilmaz BEFORE TRUNCATE ON denetim_hazirlik_belge_denetimi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
