-- 4206 D3a (KURGU bölüm 2.1, 18): PPAP paketi dosyanın o anki içeriğinin donmuş sürümüdür (P1, P2...). İçerik yalnız eklenir; sonradan
-- değişen ölçüm, seçim, sarf ya da kalibrasyon eski paketi değiştirmez. PDF özeti (D3c) bir kez yazılır, sonra değişmez.
-- Dosya silinemez kalır (paketi varken): kanıt zinciri kopmasın diye CASCADE yok. Yalnız yeni boş tablo; var olan hiçbir satır değişmez.

CREATE TABLE kalite_merkezi_ppap_paketi (
  dosya_id int NOT NULL CONSTRAINT kalite_merkezi_ppap_paketi_dosya REFERENCES kalite_merkezi_ppap_dosyasi (id) ON DELETE RESTRICT,
  paket_no int NOT NULL CONSTRAINT kalite_merkezi_ppap_paketi_no CHECK (paket_no > 0),
  icerik jsonb NOT NULL CONSTRAINT kalite_merkezi_ppap_paketi_icerik CHECK (jsonb_typeof(icerik) = 'object'),
  hazirlayan_id int NOT NULL CONSTRAINT kalite_merkezi_ppap_paketi_hazirlayan REFERENCES kisi (id),
  hazirlama timestamptz NOT NULL DEFAULT now(),
  pdf_ozeti text CONSTRAINT kalite_merkezi_ppap_paketi_pdf_ozeti CHECK (pdf_ozeti ~ '^[0-9a-f]{64}$'),
  pdf_ureten_id int CONSTRAINT kalite_merkezi_ppap_paketi_pdf_ureten REFERENCES kisi (id),
  pdf_uretildi timestamptz,
  PRIMARY KEY (dosya_id, paket_no),
  CONSTRAINT kalite_merkezi_ppap_paketi_pdf_butun CHECK ((pdf_ozeti IS NULL) = (pdf_ureten_id IS NULL) AND (pdf_ozeti IS NULL) = (pdf_uretildi IS NULL))
);
CREATE INDEX kalite_merkezi_ppap_paketi_hazirlayan_idx ON kalite_merkezi_ppap_paketi (hazirlayan_id);
CREATE INDEX kalite_merkezi_ppap_paketi_pdf_ureten_idx ON kalite_merkezi_ppap_paketi (pdf_ureten_id);

-- Paket yalnız eklenir; tek izinli değişiklik PDF alanlarının boşken bir kez doldurulmasıdır.
CREATE FUNCTION kalite_merkezi_ppap_paketi_koru() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.pdf_ozeti IS NULL AND NEW.pdf_ozeti IS NOT NULL
     AND NEW.dosya_id = OLD.dosya_id AND NEW.paket_no = OLD.paket_no AND NEW.icerik = OLD.icerik
     AND NEW.hazirlayan_id = OLD.hazirlayan_id AND NEW.hazirlama = OLD.hazirlama THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'kalite_merkezi_ppap_paketi tablosuna yalnız ekleme yapılır (PDF bir kez yazılır)';
END $$;
CREATE TRIGGER kalite_merkezi_ppap_paketi_degismez BEFORE UPDATE OR DELETE ON kalite_merkezi_ppap_paketi
  FOR EACH ROW EXECUTE FUNCTION kalite_merkezi_ppap_paketi_koru();
CREATE TRIGGER kalite_merkezi_ppap_paketi_bosaltilmaz BEFORE TRUNCATE ON kalite_merkezi_ppap_paketi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
