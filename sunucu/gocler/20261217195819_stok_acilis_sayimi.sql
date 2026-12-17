-- 4596: depo açılış sayımı. Depo başına tek açık oturum; sayan palet başına satır yazar, satır o an kendi lot no'sunu alır (etiket kimliği).
-- Aktif kartın satırı oturumun başlangıç belgesine (stok_mal_kabul tür 'baslangic') giriş olarak yazılır; taslak kartın satırı kart
-- onayını bekler. Açılışta deponun bakiye görüntüsü alınır: bitirde eski stok yalnız bu görüntü kadar sıfırlanır (sonradan giren korunur).
CREATE TABLE stok_acilis_sayimi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  depo_id int NOT NULL CONSTRAINT stok_acilis_sayimi_depo_var REFERENCES stok_depo,
  durum text NOT NULL DEFAULT 'acik' CONSTRAINT stok_acilis_sayimi_durum_degeri CHECK (durum IN ('acik', 'bitti')),
  -- Belge ilk yazılan satırla açılır: satırsız oturum boş mal kabul belgesi bırakmaz.
  mal_kabul_id int CONSTRAINT stok_acilis_sayimi_belge_var REFERENCES stok_mal_kabul,
  acan_id int NOT NULL CONSTRAINT stok_acilis_sayimi_acan_var REFERENCES kisi,
  acilis timestamptz NOT NULL DEFAULT now(),
  bitiren_id int CONSTRAINT stok_acilis_sayimi_bitiren_var REFERENCES kisi,
  bitis timestamptz,
  surum integer NOT NULL DEFAULT 1,
  CONSTRAINT stok_acilis_sayimi_belge_tek UNIQUE (mal_kabul_id),
  CONSTRAINT stok_acilis_sayimi_bitis_butun CHECK ((durum = 'bitti') = (bitis IS NOT NULL) AND (bitis IS NULL) = (bitiren_id IS NULL))
);
CREATE UNIQUE INDEX stok_acilis_sayimi_acik_tek ON stok_acilis_sayimi (depo_id) WHERE durum = 'acik';
CREATE INDEX stok_acilis_sayimi_depo_idx ON stok_acilis_sayimi (depo_id, id);

-- Açılış anındaki bakiye (anahtar başına); yalnız eklenir.
CREATE TABLE stok_acilis_goruntusu (
  sayim_id int NOT NULL CONSTRAINT stok_acilis_goruntusu_sayim_var REFERENCES stok_acilis_sayimi,
  malzeme_id integer NOT NULL CONSTRAINT stok_acilis_goruntusu_malzeme_var REFERENCES malzeme_katalog_karti (no),
  konum_id int NOT NULL CONSTRAINT stok_acilis_goruntusu_konum_var REFERENCES stok_konum,
  parti_id bigint CONSTRAINT stok_acilis_goruntusu_parti_var REFERENCES stok_parti,
  statu_id int,
  kalite_durumu text NOT NULL,
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_acilis_goruntusu_miktar_sifir_degil CHECK (miktar <> 0)
);
CREATE INDEX stok_acilis_goruntusu_sayim_idx ON stok_acilis_goruntusu (sayim_id);
CREATE TRIGGER stok_acilis_goruntusu_yalniz_ekleme BEFORE UPDATE OR DELETE ON stok_acilis_goruntusu
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_acilis_goruntusu_bosaltma_yok BEFORE TRUNCATE ON stok_acilis_goruntusu
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

CREATE TABLE stok_acilis_satiri (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sayim_id int NOT NULL CONSTRAINT stok_acilis_satiri_sayim_var REFERENCES stok_acilis_sayimi,
  -- "Kaydet ve bas" tekrar korumasıdır: aynı kimlikle ikinci istek yeni satır ve lot açmaz.
  kaynak_kimligi text NOT NULL CONSTRAINT stok_acilis_satiri_kaynak_bicimi CHECK (btrim(kaynak_kimligi) = kaynak_kimligi AND length(kaynak_kimligi) BETWEEN 3 AND 120),
  konum_id int NOT NULL CONSTRAINT stok_acilis_satiri_konum_var REFERENCES stok_konum,
  malzeme_id integer NOT NULL CONSTRAINT stok_acilis_satiri_malzeme_var REFERENCES malzeme_katalog_karti (no),
  -- Satır yazılırken ayrılır (bekleyen satırın da etiketi basılır); demirbaş lotsuzdur.
  lot_no text,
  palet_no int NOT NULL CONSTRAINT stok_acilis_satiri_palet_pozitif CHECK (palet_no > 0),
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_acilis_satiri_miktar_pozitif CHECK (miktar > 0),
  tedarikci_parti_no text CONSTRAINT stok_acilis_satiri_parti_bicimi CHECK (btrim(tedarikci_parti_no) <> '' AND length(tedarikci_parti_no) <= 40),
  dokum_no text CONSTRAINT stok_acilis_satiri_dokum_bicimi CHECK (btrim(dokum_no) <> '' AND length(dokum_no) <= 40),
  sertifika_no text CONSTRAINT stok_acilis_satiri_sertifika_bicimi CHECK (btrim(sertifika_no) <> '' AND length(sertifika_no) <= 40),
  son_kullanma date,
  durum text NOT NULL CONSTRAINT stok_acilis_satiri_durum_degeri CHECK (durum IN ('bekliyor', 'yazildi', 'iptal')),
  bekleme_nedeni text CONSTRAINT stok_acilis_satiri_neden_bicimi CHECK (btrim(bekleme_nedeni) <> '' AND length(bekleme_nedeni) <= 300),
  parti_id bigint,
  hareket_id bigint CONSTRAINT stok_acilis_satiri_hareket_var REFERENCES stok_hareketi,
  iptal_hareket_id bigint CONSTRAINT stok_acilis_satiri_iptal_hareketi_var REFERENCES stok_hareketi,
  kisi_id int NOT NULL CONSTRAINT stok_acilis_satiri_kisi_var REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  iptal_eden_id int CONSTRAINT stok_acilis_satiri_iptal_eden_var REFERENCES kisi,
  iptal_zamani timestamptz,
  surum integer NOT NULL DEFAULT 1,
  CONSTRAINT stok_acilis_satiri_kaynak_tek UNIQUE (kaynak_kimligi),
  CONSTRAINT stok_acilis_satiri_lot_tek UNIQUE (lot_no),
  CONSTRAINT stok_acilis_satiri_parti_malzemesi FOREIGN KEY (parti_id, malzeme_id) REFERENCES stok_parti (id, malzeme_id),
  CONSTRAINT stok_acilis_satiri_yazilan_hareketli CHECK (durum <> 'yazildi' OR hareket_id IS NOT NULL),
  CONSTRAINT stok_acilis_satiri_iptal_butun CHECK ((durum = 'iptal') = (iptal_zamani IS NOT NULL) AND (iptal_zamani IS NULL) = (iptal_eden_id IS NULL)),
  CONSTRAINT stok_acilis_satiri_iptal_hareketi_yalniz_iptalde CHECK (iptal_hareket_id IS NULL OR durum = 'iptal')
);
CREATE INDEX stok_acilis_satiri_sayim_idx ON stok_acilis_satiri (sayim_id, id);
CREATE INDEX stok_acilis_satiri_bekleyen_idx ON stok_acilis_satiri (malzeme_id) WHERE durum = 'bekliyor';
