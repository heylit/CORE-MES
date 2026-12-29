-- 5459: hem bizim hem müşterinin malı olabilen kartta partinin sahibi müşteriyse burada yazar; satırı olmayan parti bizimdir. Yalnız ekleme:
-- tek yeni tablo. Sahip sonradan değişmez.
CREATE TABLE stok_parti_sahibi (
  parti_id bigint PRIMARY KEY CONSTRAINT stok_parti_sahibi_parti REFERENCES stok_parti (id),
  sahip_firma_id int NOT NULL CONSTRAINT stok_parti_sahibi_firma REFERENCES musteri_tedarikci_firma (id),
  kisi_id int NOT NULL CONSTRAINT stok_parti_sahibi_kisi REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER stok_parti_sahibi_yalniz_ekleme BEFORE UPDATE OR DELETE ON stok_parti_sahibi FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_parti_sahibi_bosaltilmaz BEFORE TRUNCATE ON stok_parti_sahibi FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
