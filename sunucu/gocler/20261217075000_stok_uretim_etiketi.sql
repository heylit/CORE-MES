-- 4570: teslimsiz üretim etiketi. Sonraki adım aynı istasyonda ya da fasonsa parça sepette kalır ama etiketi basılır; etiketlenen pay sepet
-- satırına (istasyon, malzeme, parti, statü, emir) bağlıdır. Teslim etiketli paydan düşer; bağ silinmez, red ya da iptal teslimin bağı sayılmaz.
CREATE TABLE stok_uretim_etiketi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no text NOT NULL,
  -- Basanın tekrar korumasıdır: aynı kimlikle ikinci istek yeni etiket açmaz.
  kaynak_kimligi text NOT NULL CONSTRAINT stok_uretim_etiketi_kaynak_bicimi CHECK (btrim(kaynak_kimligi) = kaynak_kimligi AND length(kaynak_kimligi) BETWEEN 3 AND 120),
  konum_id int NOT NULL CONSTRAINT stok_uretim_etiketi_konum_var REFERENCES stok_konum,
  malzeme_id integer NOT NULL CONSTRAINT stok_uretim_etiketi_malzeme_var REFERENCES malzeme_katalog_karti (no),
  parti_id bigint,
  statu_id int CONSTRAINT stok_uretim_etiketi_statu_var REFERENCES recete_rota_statu (id),
  uretim_emri_id int NOT NULL CONSTRAINT stok_uretim_etiketi_emir_var REFERENCES uretim_emri,
  cikis_op_no int NOT NULL,
  hedef_op_no int NOT NULL,
  hedef_ad text CONSTRAINT stok_uretim_etiketi_hedef_ad_bicimi CHECK (hedef_ad IS NULL OR (btrim(hedef_ad) <> '' AND length(hedef_ad) <= 120)),
  fason boolean NOT NULL,
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_uretim_etiketi_miktar_pozitif CHECK (miktar > 0),
  kisi_id int NOT NULL CONSTRAINT stok_uretim_etiketi_kisi_var REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stok_uretim_etiketi_no_tek UNIQUE (no),
  CONSTRAINT stok_uretim_etiketi_kaynak_tek UNIQUE (kaynak_kimligi),
  CONSTRAINT stok_uretim_etiketi_parti_malzemesi FOREIGN KEY (parti_id, malzeme_id) REFERENCES stok_parti (id, malzeme_id)
);
CREATE INDEX stok_uretim_etiketi_satir_idx ON stok_uretim_etiketi (konum_id, malzeme_id, uretim_emri_id, id);
CREATE TRIGGER stok_uretim_etiketi_yalniz_ekleme BEFORE UPDATE OR DELETE ON stok_uretim_etiketi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_uretim_etiketi_bosaltma_yok BEFORE TRUNCATE ON stok_uretim_etiketi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

CREATE TABLE stok_uretim_etiketi_teslim (
  etiket_id int NOT NULL CONSTRAINT stok_uretim_etiketi_teslim_etiket_var REFERENCES stok_uretim_etiketi ON DELETE RESTRICT,
  teslim_id int NOT NULL CONSTRAINT stok_uretim_etiketi_teslim_teslim_var REFERENCES stok_teslim ON DELETE RESTRICT,
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_uretim_etiketi_teslim_miktar_pozitif CHECK (miktar > 0),
  PRIMARY KEY (etiket_id, teslim_id)
);
CREATE INDEX stok_uretim_etiketi_teslim_teslim_idx ON stok_uretim_etiketi_teslim (teslim_id);
CREATE TRIGGER stok_uretim_etiketi_teslim_yalniz_ekleme BEFORE UPDATE OR DELETE ON stok_uretim_etiketi_teslim
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_uretim_etiketi_teslim_bosaltma_yok BEFORE TRUNCATE ON stok_uretim_etiketi_teslim
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
