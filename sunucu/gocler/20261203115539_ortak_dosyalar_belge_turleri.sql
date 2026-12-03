-- 4179 a: dosyaya belge türü ve türe göre ayrıntı alanları. Türleri ve alanları yönetici tanımlar (4179 madde 2 a).
-- Yalnız ekler: yeni tablolar ve dosyaya boş olabilen tür sütunu; var olan satır değişmez, dosyalar türsüz kalır.

-- Ayrıntı alanı bütün türlerde ortaktır: "Parça" teknik resimde de STEP'te de aynı sütundur (tabloda tek sütun).
-- metin: elle yazılır; kayit: CORE kaydından seçilir ya da elle yazılır; liste: seçeneklerden biri.
CREATE TABLE ortak_dosyalar_bilgi_alani (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ad text NOT NULL CONSTRAINT ortak_dosyalar_bilgi_alani_ad_bicimi CHECK (btrim(ad) = ad AND ad <> '' AND char_length(ad) <= 60),
  ad_anahtari text NOT NULL CONSTRAINT ortak_dosyalar_bilgi_alani_anahtar_bicimi CHECK (ad_anahtari <> '' AND char_length(ad_anahtari) <= 60),
  tur text NOT NULL CONSTRAINT ortak_dosyalar_bilgi_alani_tur_degeri CHECK (tur IN ('metin', 'kayit', 'liste')),
  -- Genel aramanın kayıt türü (paylasilan/kayit-aramasi.ts); listesi kurallar.ts'tedir, burada yalnız biçim denetlenir.
  kayit_turu text CONSTRAINT ortak_dosyalar_bilgi_alani_kayit_turu_bicimi CHECK (kayit_turu ~ '^[a-zA-Z]{2,20}$'),
  secenekler text[] NOT NULL DEFAULT '{}',
  sira int NOT NULL DEFAULT 0,
  etkin boolean NOT NULL DEFAULT true,
  surum int NOT NULL DEFAULT 1,
  CONSTRAINT ortak_dosyalar_bilgi_alani_kayit_butun CHECK ((tur = 'kayit') = (kayit_turu IS NOT NULL)),
  CONSTRAINT ortak_dosyalar_bilgi_alani_liste_butun CHECK ((tur = 'liste') = (cardinality(secenekler) > 0))
);
CREATE UNIQUE INDEX ortak_dosyalar_bilgi_alani_ad_tekil ON ortak_dosyalar_bilgi_alani (ad_anahtari);

CREATE TABLE ortak_dosyalar_belge_turu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ad text NOT NULL CONSTRAINT ortak_dosyalar_belge_turu_ad_bicimi CHECK (btrim(ad) = ad AND ad <> '' AND char_length(ad) <= 60),
  ad_anahtari text NOT NULL CONSTRAINT ortak_dosyalar_belge_turu_anahtar_bicimi CHECK (ad_anahtari <> '' AND char_length(ad_anahtari) <= 60),
  sira int NOT NULL DEFAULT 0,
  -- Silme yok: kullanılmayan tür kapatılır; ona bağlı dosyalar türünü korur.
  etkin boolean NOT NULL DEFAULT true,
  surum int NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX ortak_dosyalar_belge_turu_ad_tekil ON ortak_dosyalar_belge_turu (ad_anahtari);

-- Türün alanları ve sırası; türün satırı yeniden yazılınca bunlar da yeniden yazılır (türün sürümü artar).
CREATE TABLE ortak_dosyalar_belge_turu_alani (
  tur_id int NOT NULL CONSTRAINT ortak_dosyalar_belge_turu_alani_tur_fk REFERENCES ortak_dosyalar_belge_turu ON DELETE CASCADE,
  alan_id int NOT NULL CONSTRAINT ortak_dosyalar_belge_turu_alani_alan_fk REFERENCES ortak_dosyalar_bilgi_alani,
  sira int NOT NULL,
  zorunlu boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tur_id, alan_id)
);

ALTER TABLE ortak_dosyalar_dosya
  ADD COLUMN belge_turu_id int CONSTRAINT ortak_dosyalar_dosya_belge_turu_fk REFERENCES ortak_dosyalar_belge_turu;
CREATE INDEX ortak_dosyalar_dosya_belge_turu ON ortak_dosyalar_dosya (belge_turu_id) WHERE belge_turu_id IS NOT NULL;

-- Dosyanın alan değeri: elle yazılan metin ya da bağlı kayıt. Bağlı kaydın başlığı bağlama anında kopyalanır (4179 madde 3 a:
-- dosyayı gören herkes görür); kayda gitmek o modülün yetkisini ister (adresi kayıt sayfası denetler). Kayıt başka modülündür,
-- yabancı anahtar yoktur. Dosya kalıcı silinince değerleri de gider.
CREATE TABLE ortak_dosyalar_dosya_bilgisi (
  dosya_id int NOT NULL CONSTRAINT ortak_dosyalar_dosya_bilgisi_dosya_fk REFERENCES ortak_dosyalar_dosya ON DELETE CASCADE,
  alan_id int NOT NULL CONSTRAINT ortak_dosyalar_dosya_bilgisi_alan_fk REFERENCES ortak_dosyalar_bilgi_alani,
  metin text CONSTRAINT ortak_dosyalar_dosya_bilgisi_metin_bicimi CHECK (btrim(metin) = metin AND metin <> '' AND char_length(metin) <= 200),
  kayit_turu text CONSTRAINT ortak_dosyalar_dosya_bilgisi_kayit_turu_bicimi CHECK (kayit_turu ~ '^[a-zA-Z]{2,20}$'),
  kayit_anahtari text CONSTRAINT ortak_dosyalar_dosya_bilgisi_kayit_anahtari_bicimi CHECK (kayit_anahtari <> '' AND char_length(kayit_anahtari) <= 120),
  kayit_basligi text CONSTRAINT ortak_dosyalar_dosya_bilgisi_kayit_basligi_bicimi CHECK (kayit_basligi <> '' AND char_length(kayit_basligi) <= 200),
  kayit_aciklamasi text CONSTRAINT ortak_dosyalar_dosya_bilgisi_kayit_aciklamasi_bicimi CHECK (char_length(kayit_aciklamasi) <= 300),
  kayit_yolu text CONSTRAINT ortak_dosyalar_dosya_bilgisi_kayit_yolu_bicimi CHECK (kayit_yolu ~ '^/[a-z0-9-]' AND char_length(kayit_yolu) <= 300),
  PRIMARY KEY (dosya_id, alan_id),
  CONSTRAINT ortak_dosyalar_dosya_bilgisi_tek_deger CHECK (
    metin IS NOT NULL AND kayit_turu IS NULL AND kayit_anahtari IS NULL AND kayit_basligi IS NULL AND kayit_aciklamasi IS NULL AND kayit_yolu IS NULL
    OR metin IS NULL AND kayit_turu IS NOT NULL AND kayit_anahtari IS NOT NULL AND kayit_basligi IS NOT NULL AND kayit_yolu IS NOT NULL
  )
);
CREATE INDEX ortak_dosyalar_dosya_bilgisi_alan ON ortak_dosyalar_dosya_bilgisi (alan_id);

-- Başlangıç türleri ve alanları (kullanıcının 03.12 listesi); yönetici Ayarlar'da değiştirir, kapatır, ekler.
INSERT INTO ortak_dosyalar_bilgi_alani (ad, ad_anahtari, tur, kayit_turu, sira) VALUES
  ('Parça', 'parça', 'kayit', 'malzeme', 10),
  ('DWG no', 'dwg no', 'metin', NULL, 20),
  ('Revizyon', 'revizyon', 'metin', NULL, 30),
  ('Teklif no', 'teklif no', 'metin', NULL, 40),
  ('Müşteri iş emri no', 'müşteri iş emri no', 'metin', NULL, 50),
  ('Müşteri siparişi', 'müşteri siparişi', 'kayit', 'siparis', 60),
  ('Satın alma siparişi', 'satın alma siparişi', 'kayit', 'alim', 70),
  ('Üretim emri', 'üretim emri', 'kayit', 'emir', 80),
  ('Firma', 'firma', 'kayit', 'firma', 90);

INSERT INTO ortak_dosyalar_belge_turu (ad, ad_anahtari, sira) VALUES
  ('Müşteri teknik resim', 'müşteri teknik resim', 10),
  ('Müşteri STEP', 'müşteri step', 20),
  ('EBOM', 'ebom', 30),
  ('Müşteri satış teklifi', 'müşteri satış teklifi', 40),
  ('Satın alma teklifi', 'satın alma teklifi', 50),
  ('Satın alma siparişi', 'satın alma siparişi', 60),
  ('Müşteri iş emri', 'müşteri iş emri', 70),
  ('Müşteri siparişi', 'müşteri siparişi', 80),
  ('Üretim emri belgesi', 'üretim emri belgesi', 90);

INSERT INTO ortak_dosyalar_belge_turu_alani (tur_id, alan_id, sira, zorunlu)
SELECT t.id, a.id, x.sira, x.zorunlu
  FROM (VALUES
    ('müşteri teknik resim', 'parça', 1, true), ('müşteri teknik resim', 'dwg no', 2, false), ('müşteri teknik resim', 'revizyon', 3, true),
    ('müşteri step', 'parça', 1, true), ('müşteri step', 'revizyon', 2, false),
    ('ebom', 'parça', 1, true), ('ebom', 'revizyon', 2, false),
    ('müşteri satış teklifi', 'teklif no', 1, true), ('müşteri satış teklifi', 'parça', 2, false),
    ('satın alma teklifi', 'teklif no', 1, true), ('satın alma teklifi', 'firma', 2, false), ('satın alma teklifi', 'parça', 3, false),
    ('satın alma siparişi', 'satın alma siparişi', 1, true), ('satın alma siparişi', 'parça', 2, false),
    ('müşteri iş emri', 'müşteri iş emri no', 1, true), ('müşteri iş emri', 'parça', 2, false), ('müşteri iş emri', 'üretim emri', 3, false),
    ('müşteri siparişi', 'müşteri siparişi', 1, true), ('müşteri siparişi', 'parça', 2, false),
    ('üretim emri belgesi', 'üretim emri', 1, true), ('üretim emri belgesi', 'parça', 2, false)
  ) AS x (tur, alan, sira, zorunlu)
  JOIN ortak_dosyalar_belge_turu t ON t.ad_anahtari = x.tur
  JOIN ortak_dosyalar_bilgi_alani a ON a.ad_anahtari = x.alan;
