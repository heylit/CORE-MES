-- 4827: siparişten fazla gelen miktarı bilerek kabul eden kişi. Fazlanın kendisi saklanmaz (teslimden hesaplanır); burada yalnız kişinin
-- hangi sayıyı, hangi sipariş miktarında ve hangi son teslimden sonra kabul ettiği durur ki fazla artınca kabul geçerliliğini yitirsin.
CREATE TABLE satin_alma_fazla_kabulu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  siparis_satiri_id int NOT NULL REFERENCES satin_alma_siparis_satiri,
  siparis_miktari numeric(18,4) NOT NULL,
  fazla numeric(18,4) NOT NULL CONSTRAINT satin_alma_fazla_kabulu_fazla CHECK (fazla > 0),
  -- Mal kabul kaydedilirken verilen onay ya da sonradan "Fazla doğru".
  kaynak text NOT NULL CONSTRAINT satin_alma_fazla_kabulu_kaynak CHECK (kaynak IN ('kabul-onayi', 'sonradan')),
  son_teslim_id int NOT NULL REFERENCES satin_alma_teslim,
  aciklama text CONSTRAINT satin_alma_fazla_kabulu_aciklama CHECK (btrim(aciklama) = aciklama AND length(aciklama) BETWEEN 1 AND 500),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL
);
CREATE INDEX satin_alma_fazla_kabulu_siparis_satiri_idx ON satin_alma_fazla_kabulu (siparis_satiri_id, id);

CREATE TRIGGER satin_alma_fazla_kabulu_degismez BEFORE UPDATE OR DELETE ON satin_alma_fazla_kabulu
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER satin_alma_fazla_kabulu_bosaltilmaz BEFORE TRUNCATE ON satin_alma_fazla_kabulu
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Teslim satırının yazıldığı an. zaman malın geldiği gündür ve düzeltmede korunur; bir düzeltmenin satırları ancak yazılma anıyla bir arada
-- okunur. Eski satırların yazılma anı bilinmez, boş kalır (kabuller bu göçten sonra başlar, yalnız sonraki satırlara bakar).
ALTER TABLE satin_alma_teslim ADD COLUMN yazilma timestamptz;
ALTER TABLE satin_alma_teslim ALTER COLUMN yazilma SET DEFAULT now();
