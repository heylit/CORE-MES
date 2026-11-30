-- 4016 (Soru Merkezi, 30.11.2026): şirket formlarının ortak şablon kütüphanesi ve doldurulan kayıtlar. Yalnız yeni tablo ekler.
-- Şablon taslak olarak düzenlenir; yayınlanan her revizyon değişmez bir sürüm satırıdır. Kayıt doldurulduğu sürümü anar,
-- onaylanınca kilitlenir (düzeltme yeni kayıttır). Başlık (logo, form adı, doküman no, rev, sayfa) ve imza bloğu şablonda sabittir.

CREATE TABLE formlar_sablon (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kod text NOT NULL CONSTRAINT formlar_sablon_kod_dolu CHECK (btrim(kod) <> ''),
  ad text NOT NULL CONSTRAINT formlar_sablon_ad_dolu CHECK (btrim(ad) <> ''),
  kategori text NOT NULL CONSTRAINT formlar_sablon_kategori_dolu CHECK (btrim(kategori) <> ''),
  durum text NOT NULL DEFAULT 'taslak' CONSTRAINT formlar_sablon_durum CHECK (durum IN ('taslak', 'yayinda', 'arsiv')),
  yon text NOT NULL DEFAULT 'dikey' CONSTRAINT formlar_sablon_yon CHECK (yon IN ('dikey', 'yatay')),
  -- Boş liste: işlemi olan her rol. Dolu liste: yalnız bu roller (rol kimliği; rol adı değişse de bağ kalır).
  dolduran_roller int[] NOT NULL DEFAULT '{}',
  onaylayan_roller int[] NOT NULL DEFAULT '{}',
  -- Düzenlenen taslak öğeler; yayınlanınca sürüm satırına kopyalanır.
  taslak jsonb NOT NULL DEFAULT '{"ogeler":[]}' CONSTRAINT formlar_sablon_taslak CHECK (jsonb_typeof(taslak) = 'object'),
  olusturan_id int NOT NULL CONSTRAINT formlar_sablon_olusturan REFERENCES kisi (id),
  olusturma timestamptz NOT NULL DEFAULT now(),
  guncelleyen_id int CONSTRAINT formlar_sablon_guncelleyen REFERENCES kisi (id),
  guncelleme timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT formlar_sablon_surum CHECK (surum >= 1),
  CONSTRAINT formlar_sablon_kod_tek UNIQUE (kod)
);
CREATE TRIGGER formlar_sablon_degisiklik AFTER INSERT OR UPDATE OR DELETE ON formlar_sablon
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'olusturan_id', 'olusturma', 'guncelleyen_id', 'guncelleme');

CREATE TABLE formlar_sablon_surumu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sablon_id int NOT NULL CONSTRAINT formlar_sablon_surumu_sablon REFERENCES formlar_sablon (id),
  rev_no text NOT NULL CONSTRAINT formlar_sablon_surumu_rev_dolu CHECK (btrim(rev_no) <> ''),
  rev_tarihi date NOT NULL,
  -- Yayın anındaki başlık bilgisi de kopyalanır: şablonun adı sonra değişse de eski kayıt kendi başlığıyla basılır.
  kod text NOT NULL,
  ad text NOT NULL,
  yon text NOT NULL CONSTRAINT formlar_sablon_surumu_yon CHECK (yon IN ('dikey', 'yatay')),
  icerik jsonb NOT NULL CONSTRAINT formlar_sablon_surumu_icerik CHECK (jsonb_typeof(icerik) = 'object'),
  yayinlayan_id int NOT NULL CONSTRAINT formlar_sablon_surumu_yayinlayan REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT formlar_sablon_surumu_rev_tek UNIQUE (sablon_id, rev_no)
);
CREATE INDEX formlar_sablon_surumu_son ON formlar_sablon_surumu (sablon_id, id DESC);
CREATE TRIGGER formlar_sablon_surumu_yalniz_ekleme BEFORE UPDATE OR DELETE ON formlar_sablon_surumu
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();

CREATE TABLE formlar_kayit (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no text NOT NULL CONSTRAINT formlar_kayit_no_dolu CHECK (btrim(no) <> ''),
  sablon_surumu_id int NOT NULL CONSTRAINT formlar_kayit_sablon_surumu REFERENCES formlar_sablon_surumu (id),
  durum text NOT NULL DEFAULT 'taslak' CONSTRAINT formlar_kayit_durum CHECK (durum IN ('taslak', 'onay-bekliyor', 'geri-gonderildi', 'onaylandi')),
  cevaplar jsonb NOT NULL DEFAULT '{}' CONSTRAINT formlar_kayit_cevaplar CHECK (jsonb_typeof(cevaplar) = 'object'),
  -- Düzeltme kaydı onaylanmış eskisini anar.
  duzelttigi_id int CONSTRAINT formlar_kayit_duzelttigi REFERENCES formlar_kayit (id),
  hazirlayan_id int NOT NULL CONSTRAINT formlar_kayit_hazirlayan REFERENCES kisi (id),
  olusturma timestamptz NOT NULL DEFAULT now(),
  onaya_gonderme timestamptz,
  onaylayan_id int CONSTRAINT formlar_kayit_onaylayan REFERENCES kisi (id),
  onay_zamani timestamptz,
  guncelleme timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT formlar_kayit_surum CHECK (surum >= 1),
  CONSTRAINT formlar_kayit_no_tek UNIQUE (no),
  CONSTRAINT formlar_kayit_onay_butun CHECK ((durum = 'onaylandi') = (onaylayan_id IS NOT NULL AND onay_zamani IS NOT NULL)),
  CONSTRAINT formlar_kayit_kendi_onayi CHECK (onaylayan_id IS NULL OR onaylayan_id <> hazirlayan_id)
);
CREATE INDEX formlar_kayit_liste ON formlar_kayit (olusturma DESC, id DESC);
CREATE INDEX formlar_kayit_durum ON formlar_kayit (durum, id DESC);
CREATE TRIGGER formlar_kayit_degisiklik AFTER INSERT OR UPDATE OR DELETE ON formlar_kayit
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'olusturma', 'guncelleme');

-- Onaylanan kayıt kilitlidir: veritabanı da reddeder, uygulamadaki kural atlanırsa bile.
CREATE FUNCTION formlar_kayit_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.durum = 'onaylandi' THEN
    RAISE EXCEPTION 'Onaylanan form değiştirilemez (kayıt %).', OLD.no USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER formlar_kayit_kilit BEFORE UPDATE OR DELETE ON formlar_kayit
  FOR EACH ROW EXECUTE FUNCTION formlar_kayit_kilidi();

CREATE TABLE formlar_kayit_olayi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kayit_id int NOT NULL CONSTRAINT formlar_kayit_olayi_kayit REFERENCES formlar_kayit (id),
  olay text NOT NULL CONSTRAINT formlar_kayit_olayi_olay CHECK (olay IN ('olusturdu', 'kaydetti', 'onaya-gonderdi', 'geri-gonderdi', 'onayladi')),
  neden text,
  kisi_id int NOT NULL CONSTRAINT formlar_kayit_olayi_kisi REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX formlar_kayit_olayi_kayit ON formlar_kayit_olayi (kayit_id, id);
CREATE TRIGGER formlar_kayit_olayi_yalniz_ekleme BEFORE UPDATE OR DELETE ON formlar_kayit_olayi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
