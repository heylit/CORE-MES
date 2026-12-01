-- Sorumluluk matrisi ile sistem yetkilerinin uyumu (4100 a): faaliyet ilgili işlemlere bağlanır. Bağ yalnız uyumsuzluğu
-- göstermek içindir; hiçbir yetki denetimi bu tabloya bakmaz, rol_islemi değişmez. Yalnız ekler: bir yeni tablo.
CREATE TABLE raci_faaliyet_islemi (
  faaliyet_id int NOT NULL REFERENCES raci_faaliyeti ON DELETE CASCADE,
  islem text NOT NULL CONSTRAINT raci_faaliyet_islemi_bicim CHECK (islem ~ '^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$' AND length(islem) <= 100),
  PRIMARY KEY (faaliyet_id, islem)
);
