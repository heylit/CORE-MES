-- 5450: talep kategorisi numaranın ön kodunu, talep türünü, kimin açabildiğini, planlama onayını ve satın alma sorumlusunu belirler. Kural ayrı
-- tablodadır: kategori adları listesini baştan yazan eski ekran kuralı silemez. Kuralı olmayan ad eski taleplerde okunur, yeni talepte kapalıdır.
CREATE TABLE satin_alma_kategori_kurali (
  on_kod text PRIMARY KEY CONSTRAINT satin_alma_kategori_kurali_on_kod CHECK (on_kod ~ '^[A-Z]{2,4}$' AND on_kod <> 'ST'),
  ad text NOT NULL CONSTRAINT satin_alma_kategori_kurali_ad CHECK (btrim(ad) = ad AND ad <> '' AND length(ad) <= 60),
  -- Adı değişen kategorinin eski adları: eski talep kendi adını taşır, sorumlusu ve bütçe kalemi bununla bulunur.
  eski_adlar text[] NOT NULL DEFAULT '{}',
  aciklama text NOT NULL DEFAULT '' CONSTRAINT satin_alma_kategori_kurali_aciklama CHECK (length(aciklama) <= 200),
  tur text NOT NULL CONSTRAINT satin_alma_kategori_kurali_tur CHECK (tur IN ('malzeme', 'hizmet', 'ikisi')),
  sira smallint NOT NULL DEFAULT 0,
  kapali boolean NOT NULL DEFAULT false,
  planlama_onayi boolean NOT NULL DEFAULT true,
  sorumlu_kisi_id int REFERENCES kisi,
  yedek_kisi_id int REFERENCES kisi,
  surum integer NOT NULL DEFAULT 1,
  guncelleme timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT satin_alma_kategori_kurali_yedek CHECK (yedek_kisi_id IS NULL OR (sorumlu_kisi_id IS NOT NULL AND yedek_kisi_id <> sorumlu_kisi_id))
);
CREATE UNIQUE INDEX satin_alma_kategori_kurali_ad_tekil ON satin_alma_kategori_kurali (ad);

-- Satın alma ve talep onaylayanlar her kategoriyi açar; burada yalnız öteki roller durur.
CREATE TABLE satin_alma_kategori_rolu (
  on_kod text NOT NULL REFERENCES satin_alma_kategori_kurali,
  rol_id int NOT NULL REFERENCES rol,
  CONSTRAINT satin_alma_kategori_rolu_pk PRIMARY KEY (on_kod, rol_id)
);

-- "Yeni satın alma talebi" görevinin kime düştüğü (boş kişi: bütün satın alma). Sorumlu izne çıkınca görev yedeğe bir kez geçer.
CREATE TABLE satin_alma_talep_gorevi (
  talep_id uuid NOT NULL REFERENCES satin_alma_talep ON DELETE CASCADE,
  kisi_id int REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT satin_alma_talep_gorevi_tekil UNIQUE NULLS NOT DISTINCT (talep_id, kisi_id)
);

INSERT INTO satin_alma_kategori_kurali (on_kod, ad, aciklama, tur, sira) VALUES
  ('URT', 'Üretim', 'Üretim emrine giren hammadde ve parça', 'malzeme', 0),
  ('KLT', 'Kalite', 'Ölçü aleti, kalibrasyon, dış ölçüm ve test', 'ikisi', 1),
  ('SUB', 'Dış üretim', 'Parçanın tamamını alt yüklenici üretir', 'hizmet', 2),
  ('DOP', 'Hizmet', 'Emrin bir adımı dışarıda yapılır: kaplama, ısıl işlem', 'hizmet', 3),
  ('SRF', 'Sarf', 'Depodan tüketilen sarf malzemesi', 'malzeme', 4),
  ('TKM', 'Takımhane', 'Kesici takım, tutucu, aparat', 'malzeme', 5),
  ('IDR', 'İdari işler', 'Ofis, bina, araç, bakım ve personel ihtiyacı', 'ikisi', 6);

INSERT INTO satin_alma_kategori_rolu (on_kod, rol_id)
SELECT m.on_kod, r.id
  FROM (VALUES
    ('URT', 'planlama_muduru'), ('URT', 'planlama_proje'), ('URT', 'uretim_muduru'), ('URT', 'takimhane_operatoru'),
    ('KLT', 'kalite'),
    ('SUB', 'planlama_muduru'), ('SUB', 'planlama_proje'),
    ('DOP', 'planlama_muduru'), ('DOP', 'planlama_proje'),
    ('SRF', 'depo'), ('SRF', 'takimhane_operatoru'), ('SRF', 'uretim_muduru'),
    ('TKM', 'takimhane_operatoru'), ('TKM', 'cam'), ('TKM', 'proses_muhendisi'),
    ('IDR', 'bakim'), ('IDR', 'idari_isler'), ('IDR', 'insan_kaynaklari')
  ) AS m (on_kod, kod) JOIN rol r ON r.kod = m.kod;
