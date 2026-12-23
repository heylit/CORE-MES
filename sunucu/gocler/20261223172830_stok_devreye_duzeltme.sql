-- 4760 D4: devreye almanın yazdığı stok satırının düzeltmesi. Eski hareket geri alınır, yenisi aynı fişe yazılır; bu tablo ikisini bağlar.
-- asil: devreye almanın yazdığı ilk hareket; karara bağlanan adedin miktarı odur, düzeltme zinciri uzasa da değişmez.
CREATE TABLE stok_devreye_duzeltmesi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  eski_hareket_id bigint NOT NULL CONSTRAINT stok_devreye_duzeltmesi_eski_tek UNIQUE REFERENCES stok_hareketi (id),
  yeni_hareket_id bigint NOT NULL CONSTRAINT stok_devreye_duzeltmesi_yeni_tek UNIQUE REFERENCES stok_hareketi (id),
  asil_hareket_id bigint NOT NULL REFERENCES stok_hareketi (id),
  gerekce text NOT NULL CONSTRAINT stok_devreye_duzeltmesi_gerekce CHECK (btrim(gerekce) <> '' AND length(gerekce) <= 200),
  kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stok_devreye_duzeltmesi_sira CHECK (yeni_hareket_id <> eski_hareket_id AND asil_hareket_id <= eski_hareket_id)
);
CREATE TRIGGER stok_devreye_duzeltmesi_degismez BEFORE UPDATE OR DELETE ON stok_devreye_duzeltmesi FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_devreye_duzeltmesi_bosaltilmaz BEFORE TRUNCATE ON stok_devreye_duzeltmesi FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
