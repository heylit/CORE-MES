-- 5415: fasona gidecek parçanın bırakılması ve depocunun teslim alması. Teslim kaydı (stok_teslim) kullanılmaz: hedefi zorunludur, çıkış
-- alanı ise stok konumu değildir; açık teslim parçayı ayırıp fasona gönderimi de kapatırdı. Açık adet saklanmaz, hareketlerden okunur.
CREATE TABLE stok_fason_devri (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  no text GENERATED ALWAYS AS ('FD-' || CASE WHEN id < 1000000 THEN lpad(id::text, 6, '0') ELSE id::text END) STORED,
  -- Bir bırakma birden çok lottan olabilir: lot başına bir satır, hepsi aynı bırakmanın.
  birakma_kimligi text NOT NULL CONSTRAINT stok_fason_devri_birakma_bicimi CHECK (btrim(birakma_kimligi) = birakma_kimligi AND length(birakma_kimligi) BETWEEN 3 AND 120),
  sira int NOT NULL CONSTRAINT stok_fason_devri_sira_pozitif CHECK (sira > 0),
  konum_id int NOT NULL CONSTRAINT stok_fason_devri_konum_var REFERENCES stok_konum,
  malzeme_id integer NOT NULL CONSTRAINT stok_fason_devri_malzeme_var REFERENCES malzeme_katalog_karti (no),
  parti_id bigint,
  statu_id int CONSTRAINT stok_fason_devri_statu_var REFERENCES recete_rota_statu (id),
  uretim_emri_id int NOT NULL CONSTRAINT stok_fason_devri_emir_var REFERENCES uretim_emri,
  -- Yabancı anahtar yok: rota değişimi bekleyen iş emrini silip yeniden kurar, bu kayıt onu durdurmaz. Adım numarası ve adı yanında durur.
  is_emri_id int NOT NULL,
  op_no int NOT NULL,
  adim_ad text CONSTRAINT stok_fason_devri_adim_ad_bicimi CHECK (adim_ad IS NULL OR (btrim(adim_ad) <> '' AND length(adim_ad) <= 120)),
  -- Boşsa istasyonun çıkış alanı.
  hedef_konum_id int CONSTRAINT stok_fason_devri_hedef_var REFERENCES stok_konum,
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_fason_devri_miktar_pozitif CHECK (miktar > 0),
  -- Bu kayıttan sonra satırda işin en çok ne kadar parçası var. Ortak lotun satırında başka işin parçası da durur; işin kendi payı satırın
  -- bakiyesinden okunamaz.
  isin_payi numeric(14,3) NOT NULL CONSTRAINT stok_fason_devri_isin_payi_eksi_degil CHECK (isin_payi >= 0),
  -- Bir adedin stoktaki miktarı (tam sayı, ondalık ya da kesir metni); geçmiş adetle okunur.
  birim_miktar text NOT NULL CONSTRAINT stok_fason_devri_birim_bicimi CHECK (btrim(birim_miktar) <> '' AND length(birim_miktar) <= 60),
  etiket_id int CONSTRAINT stok_fason_devri_etiket_var REFERENCES stok_uretim_etiketi,
  -- Kayıttan önceki son stok hareketi: yalnız ondan sonrakiler açık adedi düşürür.
  hareket_sirasi bigint NOT NULL,
  islem_kimligi xid8 NOT NULL DEFAULT pg_current_xact_id(),
  kisi_id int NOT NULL CONSTRAINT stok_fason_devri_kisi_var REFERENCES kisi,
  -- Yazıldığı an: aynı hareketten sonra yazılan iki kaydın sırası buradan okunur.
  zaman timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT stok_fason_devri_birakma_tek UNIQUE (birakma_kimligi, sira),
  CONSTRAINT stok_fason_devri_hedef_baska CHECK (hedef_konum_id IS DISTINCT FROM konum_id),
  CONSTRAINT stok_fason_devri_parti_malzemesi FOREIGN KEY (parti_id, malzeme_id) REFERENCES stok_parti (id, malzeme_id)
);
CREATE INDEX stok_fason_devri_is_emri_idx ON stok_fason_devri (is_emri_id, id);
CREATE INDEX stok_fason_devri_emir_idx ON stok_fason_devri (uretim_emri_id, id);
CREATE INDEX stok_fason_devri_zaman_idx ON stok_fason_devri (zaman, id);
CREATE TRIGGER stok_fason_devri_yalniz_ekleme BEFORE UPDATE OR DELETE ON stok_fason_devri
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_fason_devri_bosaltma_yok BEFORE TRUNCATE ON stok_fason_devri
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

CREATE TABLE stok_fason_devri_olayi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  devir_id int NOT NULL CONSTRAINT stok_fason_devri_olayi_devir_var REFERENCES stok_fason_devri,
  tur text NOT NULL CONSTRAINT stok_fason_devri_olayi_tur_degeri CHECK (tur IN ('alindi', 'geri_cekildi')),
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_fason_devri_olayi_miktar_eksi_degil CHECK (miktar >= 0),
  eksik_miktar numeric(14,3) CONSTRAINT stok_fason_devri_olayi_eksik_pozitif CHECK (eksik_miktar > 0),
  neden text CONSTRAINT stok_fason_devri_olayi_neden_bicimi CHECK (btrim(neden) <> '' AND length(neden) <= 200),
  -- Etiketi okutulmadan, listeden seçilerek alındı.
  elle boolean NOT NULL DEFAULT false,
  teslim_id int CONSTRAINT stok_fason_devri_olayi_teslim_var REFERENCES stok_teslim,
  kaynak_kimligi text NOT NULL CONSTRAINT stok_fason_devri_olayi_kaynak_bicimi CHECK (btrim(kaynak_kimligi) = kaynak_kimligi AND length(kaynak_kimligi) BETWEEN 3 AND 120),
  hareket_sirasi bigint NOT NULL,
  islem_kimligi xid8 NOT NULL DEFAULT pg_current_xact_id(),
  kisi_id int NOT NULL CONSTRAINT stok_fason_devri_olayi_kisi_var REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- Hiç bulunamayan parça da yazılır: alınan sıfır, eksik nedeniyle.
  CONSTRAINT stok_fason_devri_olayi_bos_degil CHECK (miktar > 0 OR (tur = 'alindi' AND eksik_miktar IS NOT NULL)),
  CONSTRAINT stok_fason_devri_olayi_eksik_nedenli CHECK (eksik_miktar IS NULL OR (tur = 'alindi' AND neden IS NOT NULL)),
  CONSTRAINT stok_fason_devri_olayi_yalniz_alinan CHECK (tur = 'alindi' OR (NOT elle AND teslim_id IS NULL)),
  CONSTRAINT stok_fason_devri_olayi_tek UNIQUE (kaynak_kimligi, devir_id)
);
CREATE INDEX stok_fason_devri_olayi_devir_idx ON stok_fason_devri_olayi (devir_id, id);
CREATE INDEX stok_fason_devri_olayi_zaman_idx ON stok_fason_devri_olayi (zaman, id);
CREATE TRIGGER stok_fason_devri_olayi_yalniz_ekleme BEFORE UPDATE OR DELETE ON stok_fason_devri_olayi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_fason_devri_olayi_bosaltma_yok BEFORE TRUNCATE ON stok_fason_devri_olayi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
