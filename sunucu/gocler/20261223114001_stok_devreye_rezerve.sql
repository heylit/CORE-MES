-- 4760 D3a: devreye almanın çıkışında emre ayrılandan gerçekten düşen miktar. Çıkış ayrılanı sıfırda durarak düşer; geri almada yalnız bu
-- kadar geri verilir. Satırı olmayan çıkışta (bu tablodan önce yazılmış) düşen miktar bilinmez, 0 satırı "ayrılan yoktu" demektir.
CREATE TABLE stok_devreye_rezerve_dususu (
  hareket_id bigint PRIMARY KEY REFERENCES stok_hareketi (id),
  miktar numeric(14, 3) NOT NULL CONSTRAINT stok_devreye_rezerve_dususu_miktar CHECK (miktar >= 0)
);
CREATE TRIGGER stok_devreye_rezerve_dususu_degismez BEFORE UPDATE OR DELETE ON stok_devreye_rezerve_dususu FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_devreye_rezerve_dususu_bosaltilmaz BEFORE TRUNCATE ON stok_devreye_rezerve_dususu FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
