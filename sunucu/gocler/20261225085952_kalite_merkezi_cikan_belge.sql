-- 4877 D4a: müşteriye giden kalite belgesi (ölçüm raporu, FAI, uygunluk belgesi) çıkarıldığı andaki içeriği ve PDF'inin özetiyle saklanır.
-- Yalnız eklenir: ölçüm, revizyon ya da firma adı sonradan değişse de çıkmış belge değişmez; yeniden çıkarmak yeni numaralı belgedir.
-- PDF'in kendisi dosya deposundadır. Yalnız yeni boş tablo; var olan hiçbir satır değişmez.

CREATE TABLE kalite_merkezi_cikan_belge (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tur text NOT NULL CONSTRAINT kalite_merkezi_cikan_belge_tur CHECK (tur IN ('olcum-raporu', 'fai', 'uygunluk')),
  no text NOT NULL CONSTRAINT kalite_merkezi_cikan_belge_no UNIQUE CONSTRAINT kalite_merkezi_cikan_belge_no_dolu CHECK (btrim(no) <> ''),
  uretim_emri_id int NOT NULL CONSTRAINT kalite_merkezi_cikan_belge_emir REFERENCES uretim_emri (id),
  icerik jsonb NOT NULL CONSTRAINT kalite_merkezi_cikan_belge_icerik CHECK (jsonb_typeof(icerik) = 'object'),
  pdf_ozeti text NOT NULL CONSTRAINT kalite_merkezi_cikan_belge_pdf_ozeti CHECK (pdf_ozeti ~ '^[0-9a-f]{64}$'),
  -- Çıkarıldığı anda emrin karar bekleyenleri ve bunlara rağmen çıkarma nedeni.
  bekleyen jsonb NOT NULL CONSTRAINT kalite_merkezi_cikan_belge_bekleyen CHECK (jsonb_typeof(bekleyen) = 'array'),
  neden text CONSTRAINT kalite_merkezi_cikan_belge_neden CHECK (btrim(neden) <> '' AND char_length(neden) <= 500),
  kisi_id int NOT NULL CONSTRAINT kalite_merkezi_cikan_belge_kisi REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kalite_merkezi_cikan_belge_emir_idx ON kalite_merkezi_cikan_belge (uretim_emri_id, tur);
CREATE INDEX kalite_merkezi_cikan_belge_kisi_idx ON kalite_merkezi_cikan_belge (kisi_id);
CREATE TRIGGER kalite_merkezi_cikan_belge_degismez BEFORE UPDATE OR DELETE ON kalite_merkezi_cikan_belge
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER kalite_merkezi_cikan_belge_bosaltilmaz BEFORE TRUNCATE ON kalite_merkezi_cikan_belge
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
