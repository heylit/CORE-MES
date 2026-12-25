-- 4877 D3b: sınır dışı ölçüme verilen cevap. "Yanlış yazdım" denen ölçüm silinmez, hesaplardan düşer; "doğru" denen sayılmaya devam eder.
-- Ölçüm başına tek cevap vardır ve değişmez. Cevap bekleyen ayrı tutulmaz: cevabı olmayan sınır dışı ölçümdür.
CREATE TABLE kalite_merkezi_olcum_cevabi (
  olcum_id bigint PRIMARY KEY CONSTRAINT kalite_merkezi_olcum_cevabi_olcum REFERENCES kalite_merkezi_olcum (id),
  cevap text NOT NULL CONSTRAINT kalite_merkezi_olcum_cevabi_gecerli CHECK (cevap IN ('yanlis-yazim', 'dogru')),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kalite_merkezi_olcum_cevabi_kisi_idx ON kalite_merkezi_olcum_cevabi (kisi_id);
CREATE INDEX kalite_merkezi_olcum_sinir_disi_idx ON kalite_merkezi_olcum (id) WHERE NOT uygun AND iz_tutuldu;
CREATE TRIGGER kalite_merkezi_olcum_cevabi_degismez BEFORE UPDATE OR DELETE ON kalite_merkezi_olcum_cevabi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER kalite_merkezi_olcum_cevabi_bosaltilmaz BEFORE TRUNCATE ON kalite_merkezi_olcum_cevabi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
