-- 4509: teslim alınan siparişin elle değerlendirmesi (beş ölçüt Uygun / Uygun değil, puan ağırlık toplamı). Değerlendirilmiş sipariş
-- silinmez (RESTRICT): tedarikçinin anlık puanı bu kayıtlardan hesaplanır. Göç öncesi açılmış siparişler değerlendirme beklemez.
CREATE TABLE satin_alma_siparis_degerlendirmesi (
  siparis_id int PRIMARY KEY CONSTRAINT satin_alma_siparis_degerlendirmesi_siparis REFERENCES satin_alma_siparis (id) ON DELETE RESTRICT,
  fiyat boolean NOT NULL,
  vade boolean NOT NULL,
  termin boolean NOT NULL,
  kalite boolean NOT NULL,
  df_yok boolean NOT NULL,
  puan smallint NOT NULL CONSTRAINT satin_alma_siparis_degerlendirmesi_puan CHECK (puan BETWEEN 0 AND 100),
  notlar text NOT NULL DEFAULT '' CONSTRAINT satin_alma_siparis_degerlendirmesi_notlar CHECK (length(notlar) <= 2000),
  degerlendiren_kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL,
  surum integer NOT NULL DEFAULT 1,
  CONSTRAINT satin_alma_siparis_degerlendirmesi_notlu CHECK ((fiyat AND vade AND termin AND kalite AND df_yok) OR btrim(notlar) <> '')
);

-- Var olan siparişler false kalır (UPDATE yok); göçten sonra açılan her sipariş true ile doğar.
ALTER TABLE satin_alma_siparis ADD COLUMN degerlendirme_beklenir boolean NOT NULL DEFAULT false;
ALTER TABLE satin_alma_siparis ALTER COLUMN degerlendirme_beklenir SET DEFAULT true;
