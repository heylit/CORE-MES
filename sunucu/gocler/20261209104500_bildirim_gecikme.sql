-- 4319: gecikmenin kök nedeni, açıklaması ve alınan aksiyonlar kademeli takip satırına (kaynak, kayıt) bağlı tutulur; iş kapanınca
-- satır silinmez (OTD ve haftalık rapor okur). Yalnız iki yeni, boş tablo açılır; var olan tablo değişmez.
CREATE TABLE bildirim_gecikme (
  kaynak text NOT NULL,
  kayit text NOT NULL CONSTRAINT bildirim_gecikme_kayit CHECK (btrim(kayit) <> '' AND length(kayit) <= 200),
  -- Takip satırından kopya: iş kapanıp takip satırı düşse de kayıt okunur kalır.
  no text NOT NULL CONSTRAINT bildirim_gecikme_no CHECK (length(no) <= 100),
  baslik text NOT NULL CONSTRAINT bildirim_gecikme_baslik CHECK (length(baslik) <= 200),
  son_gun date,
  -- Liste paylasilan/sozlesme/gecikme-nedenleri.ts ile aynıdır; liste değişirse bu kısıt yeni göçle değişir.
  kok_neden text CONSTRAINT bildirim_gecikme_kok_neden CHECK (kok_neden IN ('malzeme', 'fason', 'kalite', 'makine', 'planlama', 'musteri', 'muhendislik', 'kapasite', 'diger')),
  aciklama text NOT NULL DEFAULT '' CONSTRAINT bildirim_gecikme_aciklama CHECK (length(aciklama) <= 1000),
  -- Gecikmenin (K3) motorca görüldüğü an.
  acildi timestamptz NOT NULL DEFAULT now(),
  kapandi timestamptz,
  -- Kaynağın kapatılması raporda çözülmüş sayılmaz (Risk g3).
  kapanis_nedeni text CONSTRAINT bildirim_gecikme_kapanis_nedeni CHECK (kapanis_nedeni IN ('is-bitti', 'kaynak-kapali', 'iptal', 'termin-ileri')),
  surum int NOT NULL DEFAULT 1,
  degistiren_id int CONSTRAINT bildirim_gecikme_degistiren REFERENCES kisi (id),
  degisti timestamptz,
  CONSTRAINT bildirim_gecikme_tekil PRIMARY KEY (kaynak, kayit),
  CONSTRAINT bildirim_gecikme_diger_aciklamali CHECK (kok_neden IS DISTINCT FROM 'diger' OR btrim(aciklama) <> ''),
  CONSTRAINT bildirim_gecikme_kapanis_tutarli CHECK ((kapandi IS NULL) = (kapanis_nedeni IS NULL))
);
CREATE INDEX bildirim_gecikme_acik ON bildirim_gecikme (kaynak) WHERE kapandi IS NULL;

CREATE TABLE bildirim_gecikme_aksiyonu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kaynak text NOT NULL,
  kayit text NOT NULL,
  metin text NOT NULL CONSTRAINT bildirim_gecikme_aksiyonu_metin CHECK (btrim(metin) <> '' AND length(metin) <= 500),
  sorumlu_id int NOT NULL CONSTRAINT bildirim_gecikme_aksiyonu_sorumlu REFERENCES kisi (id),
  hedef date,
  yapildi timestamptz,
  yazan_id int NOT NULL CONSTRAINT bildirim_gecikme_aksiyonu_yazan REFERENCES kisi (id),
  yazildi timestamptz NOT NULL DEFAULT now(),
  surum int NOT NULL DEFAULT 1,
  CONSTRAINT bildirim_gecikme_aksiyonu_gecikme FOREIGN KEY (kaynak, kayit) REFERENCES bildirim_gecikme (kaynak, kayit)
);
CREATE INDEX bildirim_gecikme_aksiyonu_kayit ON bildirim_gecikme_aksiyonu (kaynak, kayit, id);
