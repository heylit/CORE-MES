-- 4102 (Soru Merkezi, 01.12.2026; madde 2 a, 3 a): form bölümleri (kategori) yönetilen liste olur; yeni form numarası
-- <önek>.<bölüm kodu>.FR.<NNN> biçiminde sunucuda verilir. Var olan serbest yazı kategorilerden bölüm satırı üretilir ve
-- şablonlar ona bağlanır; şablonların kategori yazısı ve doküman numarası değişmez (3 a). Şirket öneki depoda değil, ayardadır.

CREATE TABLE formlar_kategori (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kod text NOT NULL CONSTRAINT formlar_kategori_kod_bicimi CHECK (kod ~ '^[A-ZÇĞİÖŞÜ0-9]{2,6}$'),
  ad text NOT NULL CONSTRAINT formlar_kategori_ad_dolu CHECK (btrim(ad) <> ''),
  olusturan_id int CONSTRAINT formlar_kategori_olusturan REFERENCES kisi (id),
  olusturma timestamptz NOT NULL DEFAULT now(),
  guncelleyen_id int CONSTRAINT formlar_kategori_guncelleyen REFERENCES kisi (id),
  guncelleme timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT formlar_kategori_surum CHECK (surum >= 1),
  CONSTRAINT formlar_kategori_kod_tek UNIQUE (kod)
);
-- Ad tekliği Türkçe harf duyarsızdır (4045 düzeni): "Kalite" ile "KALİTE" aynı bölümdür.
CREATE UNIQUE INDEX formlar_kategori_ad_tek ON formlar_kategori (lower(translate(ad, 'IİıŞĞÜÖÇ', 'iiişğüöç')));
CREATE TRIGGER formlar_kategori_degisiklik AFTER INSERT OR UPDATE OR DELETE ON formlar_kategori
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'olusturan_id', 'olusturma', 'guncelleyen_id', 'guncelleme');

-- Tek satırlık modül ayarı: numara öneki boşsa numara bölüm kodundan başlar.
CREATE TABLE formlar_ayar (
  tek boolean PRIMARY KEY DEFAULT true CONSTRAINT formlar_ayar_tek CHECK (tek),
  numara_oneki text CONSTRAINT formlar_ayar_onek_bicimi CHECK (numara_oneki IS NULL OR numara_oneki ~ '^[A-ZÇĞİÖŞÜ0-9]{1,10}$'),
  guncelleyen_id int CONSTRAINT formlar_ayar_guncelleyen REFERENCES kisi (id),
  guncelleme timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT formlar_ayar_surum CHECK (surum >= 1)
);
INSERT INTO formlar_ayar (tek) VALUES (true);
CREATE TRIGGER formlar_ayar_degisiklik AFTER INSERT OR UPDATE OR DELETE ON formlar_ayar
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('tek', 'surum', 'guncelleyen_id', 'guncelleme');

ALTER TABLE formlar_sablon ADD COLUMN kategori_id int CONSTRAINT formlar_sablon_kategori REFERENCES formlar_kategori (id);
CREATE INDEX formlar_sablon_kategori_id ON formlar_sablon (kategori_id);

-- Var olan kategori yazıları: harf farkı gözetmeden aynı olan yazılar tek bölüm olur. Kod yazının ilk 2-3 harfidir;
-- aynı köke düşenlere sıra no eklenir. Kök yalnız harftir, ek yalnız rakamdır; bu yüzden üretilen kodlar çakışmaz.
-- Ad seçimi ve sıra "C" harmanlamasıyla yapılır: sonuç sunucunun yerel ayarına bağlı değildir.
WITH ad AS (
  SELECT lower(translate(btrim(kategori), 'IİıŞĞÜÖÇ', 'iiişğüöç')) AS anahtar, min(btrim(kategori) COLLATE "C") AS ad
  FROM formlar_sablon GROUP BY 1
), ham AS (
  SELECT ad, coalesce(nullif(left(regexp_replace(upper(translate(ad, 'çğıöşü', 'ÇĞIÖŞÜ')), '[^A-ZÇĞİÖŞÜ]', '', 'g'), 3), ''), 'KT') AS harf
  FROM ad
), koklu AS (
  SELECT ad, CASE WHEN length(harf) = 1 THEN harf || 'X' ELSE harf END AS kok FROM ham
), sirali AS (
  SELECT ad, kok, row_number() OVER (PARTITION BY kok ORDER BY ad COLLATE "C") AS n FROM koklu
)
INSERT INTO formlar_kategori (kod, ad)
SELECT kok || CASE WHEN n = 1 THEN '' ELSE n::text END, ad FROM sirali;

UPDATE formlar_sablon s SET kategori_id = k.id FROM formlar_kategori k
WHERE lower(translate(k.ad, 'IİıŞĞÜÖÇ', 'iiişğüöç')) = lower(translate(btrim(s.kategori), 'IİıŞĞÜÖÇ', 'iiişğüöç'));
