-- 4206 D4 (KURGU 22, karar 11): PSW alanları dosyada tutulur, paket hazırlanırken içerikle donar; paket bir kez elektronik onaylanır
-- (onaylayan, o anki görevi, zaman), PDF yalnız onaylı pakete bir kez yazılır. Yalnız boş sütun eklenir; var olan hiçbir satır değişmez.

ALTER TABLE kalite_merkezi_ppap_dosyasi
  ADD COLUMN musteri_firma_id int CONSTRAINT kalite_merkezi_ppap_dosyasi_musteri REFERENCES musteri_tedarikci_firma (id),
  ADD COLUMN siparis_no text CONSTRAINT kalite_merkezi_ppap_dosyasi_siparis_no CHECK (btrim(siparis_no) = siparis_no AND length(siparis_no) BETWEEN 1 AND 60),
  ADD COLUMN parca_agirligi_kg numeric(12, 4) CONSTRAINT kalite_merkezi_ppap_dosyasi_agirlik CHECK (parca_agirligi_kg > 0);
CREATE INDEX kalite_merkezi_ppap_dosyasi_musteri_idx ON kalite_merkezi_ppap_dosyasi (musteri_firma_id);

ALTER TABLE kalite_merkezi_ppap_paketi
  ADD COLUMN hazirlayan_unvan text,
  ADD COLUMN onaylayan_id int CONSTRAINT kalite_merkezi_ppap_paketi_onaylayan REFERENCES kisi (id),
  ADD COLUMN onaylayan_unvan text,
  ADD COLUMN onaylandi timestamptz,
  ADD CONSTRAINT kalite_merkezi_ppap_paketi_onay_butun CHECK ((onaylayan_id IS NULL) = (onaylandi IS NULL) AND (onaylayan_id IS NOT NULL OR onaylayan_unvan IS NULL));
CREATE INDEX kalite_merkezi_ppap_paketi_onaylayan_idx ON kalite_merkezi_ppap_paketi (onaylayan_id);

-- Paket yalnız eklenir. İzinli iki değişiklik: onay alanlarının PDF yokken bir kez doldurulması; PDF alanlarının onaylı pakette bir kez
-- doldurulması. İçerik, numara, dosya, hazırlayan (unvanı dahil) ve hazırlama hiç değişmez; silme ve boşaltma reddedilir.
CREATE OR REPLACE FUNCTION kalite_merkezi_ppap_paketi_koru() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.dosya_id = OLD.dosya_id AND NEW.paket_no = OLD.paket_no AND NEW.icerik = OLD.icerik
     AND NEW.hazirlayan_id = OLD.hazirlayan_id AND NEW.hazirlama = OLD.hazirlama
     AND NEW.hazirlayan_unvan IS NOT DISTINCT FROM OLD.hazirlayan_unvan THEN
    IF OLD.onaylayan_id IS NULL AND NEW.onaylayan_id IS NOT NULL AND OLD.pdf_ozeti IS NULL AND NEW.pdf_ozeti IS NULL THEN
      RETURN NEW;
    END IF;
    IF OLD.pdf_ozeti IS NULL AND NEW.pdf_ozeti IS NOT NULL AND OLD.onaylayan_id IS NOT NULL
       AND NEW.onaylayan_id = OLD.onaylayan_id AND NEW.onaylandi = OLD.onaylandi
       AND NEW.onaylayan_unvan IS NOT DISTINCT FROM OLD.onaylayan_unvan THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'kalite_merkezi_ppap_paketi tablosuna yalnız ekleme yapılır (onay ve PDF bir kez yazılır)';
END $$;
