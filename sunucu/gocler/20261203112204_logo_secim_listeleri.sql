-- 4172-2: Logo'daki ödeme planı, masraf merkezi, döviz, günlük kur ve proje listeleri yalnız okunup aynalanır; formlardaki seçim listeleri buradan beslenir.
-- Hepsi yeni, boş tablo; var olan tabloya ve başka modüle dokunmaz. Logo'ya hiçbir şey yazılmaz.

-- Ödeme planı (PAYPLANS); anahtar Logo kaydıdır, kod tekil değildir diye varsayılmaz.
CREATE TABLE logo_odeme_plani (
  logical_ref bigint PRIMARY KEY CONSTRAINT logo_odeme_plani_ref CHECK (logical_ref > 0),
  kod text NOT NULL CONSTRAINT logo_odeme_plani_kod CHECK (btrim(kod) <> '' AND length(kod) <= 64),
  ad text CONSTRAINT logo_odeme_plani_ad CHECK (ad IS NULL OR length(ad) <= 200),
  aktif boolean NOT NULL,
  is_gunu int,
  son_okuma timestamptz NOT NULL
);

-- Ödeme planı satırı (PAYLINES); plan yeniden okununca satırları baştan yazılır.
CREATE TABLE logo_odeme_plani_satiri (
  plan_ref bigint NOT NULL REFERENCES logo_odeme_plani (logical_ref) ON DELETE CASCADE,
  sira int NOT NULL CONSTRAINT logo_odeme_plani_satiri_sira CHECK (sira >= 0),
  gun_sonra int,
  gun int,
  ay int,
  yil int,
  odeme_turu int,
  tarih_turu int,
  kesin_tarih date,
  PRIMARY KEY (plan_ref, sira)
);

-- Masraf merkezi (EMCENTER).
CREATE TABLE logo_masraf_merkezi (
  logical_ref bigint PRIMARY KEY CONSTRAINT logo_masraf_merkezi_ref CHECK (logical_ref > 0),
  kod text NOT NULL CONSTRAINT logo_masraf_merkezi_kod CHECK (btrim(kod) <> '' AND length(kod) <= 64),
  ad text CONSTRAINT logo_masraf_merkezi_ad CHECK (ad IS NULL OR length(ad) <= 200),
  ozel_kod text CONSTRAINT logo_masraf_merkezi_ozel_kod CHECK (ozel_kod IS NULL OR length(ozel_kod) <= 64),
  aktif boolean NOT NULL,
  son_okuma timestamptz NOT NULL
);

-- Döviz türü (L_CURRENCYLIST, firma 0 ve çalışılan firma); Logo döviz türü numarası anahtardır.
CREATE TABLE logo_doviz (
  tur int PRIMARY KEY CONSTRAINT logo_doviz_tur CHECK (tur >= 0),
  kod text NOT NULL CONSTRAINT logo_doviz_kod CHECK (btrim(kod) <> '' AND length(kod) <= 16),
  ad text CONSTRAINT logo_doviz_ad CHECK (ad IS NULL OR length(ad) <= 100),
  simge text CONSTRAINT logo_doviz_simge CHECK (simge IS NULL OR length(simge) <= 16),
  kullanimda boolean NOT NULL,
  son_okuma timestamptz NOT NULL
);

-- Günlük kur (L_DAILYEXCHANGES): döviz türü ve tarih başına dört kur sütunu olduğu gibi. Hangisinin alış, satış ya da efektif
-- olduğu ölçülmeden anlam verilmez (4172-2, --olc kur); bu yüzden sütunlar Logo'daki sırayla tutulur.
CREATE TABLE logo_kur (
  doviz_turu int NOT NULL CONSTRAINT logo_kur_doviz CHECK (doviz_turu >= 0),
  tarih date NOT NULL,
  kur1 numeric CONSTRAINT logo_kur_kur1 CHECK (kur1 IS NULL OR kur1 >= 0),
  kur2 numeric CONSTRAINT logo_kur_kur2 CHECK (kur2 IS NULL OR kur2 >= 0),
  kur3 numeric CONSTRAINT logo_kur_kur3 CHECK (kur3 IS NULL OR kur3 >= 0),
  kur4 numeric CONSTRAINT logo_kur_kur4 CHECK (kur4 IS NULL OR kur4 >= 0),
  son_okuma timestamptz NOT NULL,
  PRIMARY KEY (doviz_turu, tarih)
);

-- Proje (PROJECT); since imleci Logo değişiklik zamanıyla ilerler.
CREATE TABLE logo_proje (
  logical_ref bigint PRIMARY KEY CONSTRAINT logo_proje_ref CHECK (logical_ref > 0),
  kod text NOT NULL CONSTRAINT logo_proje_kod CHECK (btrim(kod) <> '' AND length(kod) <= 64),
  ad text CONSTRAINT logo_proje_ad CHECK (ad IS NULL OR length(ad) <= 200),
  aktif boolean NOT NULL,
  logo_degisme timestamptz,
  son_okuma timestamptz NOT NULL
);

-- Liste başına son başarılı okuma ve kayıt sayısı (logo_liste_okuma'ya dokunmamak için ayrı).
CREATE TABLE logo_secim_listesi_okuma (
  liste text PRIMARY KEY CONSTRAINT logo_secim_listesi_okuma_liste CHECK (liste IN ('odeme-plani', 'masraf-merkezi', 'doviz', 'kur', 'proje')),
  son_okuma timestamptz NOT NULL,
  sayi int NOT NULL CONSTRAINT logo_secim_listesi_okuma_sayi CHECK (sayi >= 0)
);
