-- 4620 D1: üretim lotu, var olan refakat partisi kaydının büyümüş hâlidir (karar 1A). Var olan satırlar değişmez (4a):
-- yeni sütunlar boş ya da sıfır varsayılanla eklenir, eski kartlar eski numarasıyla okunur. Soy ve emir akışı yeni tablodur.
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM stok_refakat_partisi;
  RAISE NOTICE 'stok_uretim_lotu: % refakat partisi satiri degismez.', n;
END $$;

ALTER TABLE stok_refakat_partisi
  -- Kök numarası ayardaki kalıptan (varsayılan UL-<yy><5 hane>), ekli lotta kök + "-" + ek (UL-2600123-A, -K1). Eski kartta boş.
  ADD COLUMN lot_no text CONSTRAINT stok_refakat_partisi_lot_no_tek UNIQUE
    CONSTRAINT stok_refakat_partisi_lot_no_bicimi CHECK (lot_no IS NULL OR (btrim(lot_no) = lot_no AND lot_no <> '' AND length(lot_no) <= 48)),
  -- Kökün kendisinde boş; bölünen, birleşen ve kalite ayrımıyla doğan lot kökünü gösterir (ek sayaçları kökte tutulur).
  ADD COLUMN kok_refakat_partisi_id int CONSTRAINT stok_refakat_partisi_kok_var REFERENCES stok_refakat_partisi,
  ADD COLUMN ek text CONSTRAINT stok_refakat_partisi_ek_bicimi CHECK (ek IS NULL OR ek ~ '^([A-Z]{1,2}|[KHW][0-9]+)$'),
  -- Doğarken donan rota revizyonu ve mamul (MM) revizyonu; rota sonradan revize edilse de lot başladığıyla biter.
  ADD COLUMN rota_revizyonu_id int CONSTRAINT stok_refakat_partisi_rota_revizyonu_var REFERENCES rota_revizyonu,
  ADD COLUMN mamul_revizyonu text CONSTRAINT stok_refakat_partisi_mamul_revizyonu_bicimi CHECK (mamul_revizyonu IS NULL OR (btrim(mamul_revizyonu) <> '' AND length(mamul_revizyonu) <= 40)),
  -- Çift doğum anahtarı (Risk, madde 11): lot hazırlıkta toplama adımından doğar; aynı adım aynı emre ikinci lot doğurmaz.
  ADD COLUMN toplama_adimi_id bigint CONSTRAINT stok_refakat_partisi_toplama_adimi_var REFERENCES stok_toplama_adimi,
  -- Atlanan rota adımları (OP no).
  ADD COLUMN atlanan_adimlar int[] NOT NULL DEFAULT '{}',
  -- Kökün ek sayaçları: son harf sırası (A=1) ve K/H/W sırası. Yalnız kökte artar; ötekilerde 0 kalır.
  ADD COLUMN son_harf_sira int NOT NULL DEFAULT 0 CONSTRAINT stok_refakat_partisi_son_harf_sira_eksi_degil CHECK (son_harf_sira >= 0),
  ADD COLUMN k_sira int NOT NULL DEFAULT 0 CONSTRAINT stok_refakat_partisi_k_sira_eksi_degil CHECK (k_sira >= 0),
  ADD COLUMN h_sira int NOT NULL DEFAULT 0 CONSTRAINT stok_refakat_partisi_h_sira_eksi_degil CHECK (h_sira >= 0),
  ADD COLUMN w_sira int NOT NULL DEFAULT 0 CONSTRAINT stok_refakat_partisi_w_sira_eksi_degil CHECK (w_sira >= 0),
  ADD CONSTRAINT stok_refakat_partisi_kok_kendisi_degil CHECK (kok_refakat_partisi_id <> id),
  -- Kökün eki yoktur; kökü olanın eki vardır. İkisi de yalnız numaralı (yeni akış) lotta dolar.
  ADD CONSTRAINT stok_refakat_partisi_ek_koklu CHECK ((ek IS NULL) = (kok_refakat_partisi_id IS NULL)),
  ADD CONSTRAINT stok_refakat_partisi_ek_numarali CHECK (ek IS NULL OR lot_no IS NOT NULL);

CREATE INDEX stok_refakat_partisi_kok_idx ON stok_refakat_partisi (kok_refakat_partisi_id) WHERE kok_refakat_partisi_id IS NOT NULL;
CREATE UNIQUE INDEX stok_refakat_partisi_toplama_tek ON stok_refakat_partisi (toplama_adimi_id, uretim_emri_id) WHERE toplama_adimi_id IS NOT NULL;
CREATE INDEX stok_refakat_partisi_lot_liste_idx ON stok_refakat_partisi (kayit_zamani, id) WHERE lot_no IS NOT NULL;

-- Eski kural (#123) "aynı emre aynı lotun kalanı aynı partiyle" yalnız numarasız (eski akış) kartta sürer; yeni akışta her
-- hazırlık yeni üretim lotudur (E3 değişsin). Dizin değişimidir, satır yazılmaz.
DROP INDEX stok_refakat_partisi_tek;
CREATE UNIQUE INDEX stok_refakat_partisi_tek ON stok_refakat_partisi (uretim_emri_id, parti_id) WHERE durum = 'acik' AND lot_no IS NULL;

-- Lotun soyu: bölme, birleşme, kalite ayrımı (K/H/W), tüketim (montajda alt lot), devir (sahipsiz lot yeni emre) ve iptal.
-- Bugünkü tek üst bağı (ust_refakat_partisi_id, birlestigi_refakat_partisi_id) çok kaynaklı birleşmeyi taşımaz; o iki sütun okunur kalır.
CREATE TABLE stok_uretim_lotu_soyu (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ust_refakat_partisi_id int NOT NULL CONSTRAINT stok_uretim_lotu_soyu_ust_var REFERENCES stok_refakat_partisi,
  alt_refakat_partisi_id int NOT NULL CONSTRAINT stok_uretim_lotu_soyu_alt_var REFERENCES stok_refakat_partisi,
  tur text NOT NULL CONSTRAINT stok_uretim_lotu_soyu_tur_degeri CHECK (tur IN ('bolme', 'birlesme', 'karantina', 'hurda', 'rework', 'tuketim', 'devir')),
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_uretim_lotu_soyu_miktar_pozitif CHECK (miktar > 0),
  kisi_id int NOT NULL CONSTRAINT stok_uretim_lotu_soyu_kisi_var REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stok_uretim_lotu_soyu_kendine_degil CHECK (ust_refakat_partisi_id <> alt_refakat_partisi_id),
  CONSTRAINT stok_uretim_lotu_soyu_tek UNIQUE (ust_refakat_partisi_id, alt_refakat_partisi_id, tur)
);
CREATE INDEX stok_uretim_lotu_soyu_alt_idx ON stok_uretim_lotu_soyu (alt_refakat_partisi_id);
CREATE TRIGGER stok_uretim_lotu_soyu_yalniz_ekleme BEFORE UPDATE OR DELETE ON stok_uretim_lotu_soyu
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_uretim_lotu_soyu_bosaltilmaz BEFORE TRUNCATE ON stok_uretim_lotu_soyu
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Emrin akışı ilk hazırlıkta döner (T7): satırı olan emir yeni (lotlu) akıştadır; ayar sonradan değişse de emir ortasında akış değişmez.
-- Emir tablosu üretim emirleri modülünündür; işaret stokta tutulur.
CREATE TABLE stok_uretim_lotu_emri (
  uretim_emri_id int PRIMARY KEY, -- Aşama 2: yabancı anahtar ayrı göçle (stok_refakat_partisi gibi)
  kisi_id int NOT NULL CONSTRAINT stok_uretim_lotu_emri_kisi_var REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER stok_uretim_lotu_emri_yalniz_ekleme BEFORE UPDATE OR DELETE ON stok_uretim_lotu_emri
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_uretim_lotu_emri_bosaltilmaz BEFORE TRUNCATE ON stok_uretim_lotu_emri
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
