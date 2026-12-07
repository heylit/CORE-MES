-- 4206 D5 (KURGU 23): son paket müşteriye bir kez gönderilir (gönderen, zaman; yalnız onaylı ve PDF'li pakette) ve müşteri kararı gönderilen
-- pakete bir kez yazılır (karar, not, karar veren, zaman, isteğe bağlı müşteri imzalı PSW özeti). Paket, hazırlandığı andaki dosya sürümünü
-- taşır: gönderim kapısı paketten sonra değişen dosyayı ayırır. Yalnız boş sütun eklenir; var olan hiçbir satır değişmez.

ALTER TABLE kalite_merkezi_ppap_paketi
  ADD COLUMN hazirlanan_surum int CONSTRAINT kalite_merkezi_ppap_paketi_hazirlanan_surum CHECK (hazirlanan_surum > 0),
  ADD COLUMN gonderen_id int CONSTRAINT kalite_merkezi_ppap_paketi_gonderen REFERENCES kisi (id),
  ADD COLUMN gonderme timestamptz,
  ADD COLUMN musteri_karari text CONSTRAINT kalite_merkezi_ppap_paketi_musteri_karari CHECK (musteri_karari IN ('onaylandi', 'sartli', 'ret')),
  ADD COLUMN musteri_karar_notu text
    CONSTRAINT kalite_merkezi_ppap_paketi_karar_notu CHECK (btrim(musteri_karar_notu) = musteri_karar_notu AND length(musteri_karar_notu) BETWEEN 1 AND 500),
  ADD COLUMN karar_veren_id int CONSTRAINT kalite_merkezi_ppap_paketi_karar_veren REFERENCES kisi (id),
  ADD COLUMN karar_zamani timestamptz,
  ADD COLUMN musteri_psw_ozeti text CONSTRAINT kalite_merkezi_ppap_paketi_musteri_psw CHECK (musteri_psw_ozeti ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT kalite_merkezi_ppap_paketi_gonderim_butun CHECK (
    (gonderen_id IS NULL) = (gonderme IS NULL)
    AND (gonderme IS NULL OR (onaylayan_id IS NOT NULL AND pdf_ozeti IS NOT NULL))),
  ADD CONSTRAINT kalite_merkezi_ppap_paketi_karar_butun CHECK (
    (musteri_karari IS NULL) = (karar_veren_id IS NULL) AND (musteri_karari IS NULL) = (karar_zamani IS NULL)
    AND (musteri_karari IS NULL OR gonderme IS NOT NULL)
    AND (musteri_karari IS DISTINCT FROM 'sartli' OR musteri_karar_notu IS NOT NULL)
    AND (musteri_karari IS DISTINCT FROM 'ret' OR musteri_karar_notu IS NOT NULL)
    AND (musteri_karari IS NOT NULL OR (musteri_karar_notu IS NULL AND musteri_psw_ozeti IS NULL)));
CREATE INDEX kalite_merkezi_ppap_paketi_gonderen_idx ON kalite_merkezi_ppap_paketi (gonderen_id);
CREATE INDEX kalite_merkezi_ppap_paketi_karar_veren_idx ON kalite_merkezi_ppap_paketi (karar_veren_id);

-- Paket yalnız eklenir. İzinli dört değişiklik, her biri bir kez ve öncekiler değişmeden: onay (PDF yokken), PDF (onaylı pakette),
-- gönderim (onaylı ve PDF'li pakette), müşteri kararı (gönderilmiş pakette). İçerik, numara, dosya, hazırlayan (unvanı dahil), hazırlama
-- ve hazırlanan sürüm hiç değişmez; silme ve boşaltma reddedilir.
CREATE OR REPLACE FUNCTION kalite_merkezi_ppap_paketi_koru() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.dosya_id = OLD.dosya_id AND NEW.paket_no = OLD.paket_no AND NEW.icerik = OLD.icerik
     AND NEW.hazirlayan_id = OLD.hazirlayan_id AND NEW.hazirlama = OLD.hazirlama
     AND NEW.hazirlayan_unvan IS NOT DISTINCT FROM OLD.hazirlayan_unvan
     AND NEW.hazirlanan_surum IS NOT DISTINCT FROM OLD.hazirlanan_surum THEN
    IF OLD.onaylayan_id IS NULL AND NEW.onaylayan_id IS NOT NULL AND OLD.pdf_ozeti IS NULL AND NEW.pdf_ozeti IS NULL
       AND NEW.gonderen_id IS NULL AND NEW.musteri_karari IS NULL THEN
      RETURN NEW;
    END IF;
    IF OLD.pdf_ozeti IS NULL AND NEW.pdf_ozeti IS NOT NULL AND OLD.onaylayan_id IS NOT NULL
       AND NEW.onaylayan_id = OLD.onaylayan_id AND NEW.onaylandi = OLD.onaylandi
       AND NEW.onaylayan_unvan IS NOT DISTINCT FROM OLD.onaylayan_unvan
       AND NEW.gonderen_id IS NULL AND NEW.musteri_karari IS NULL THEN
      RETURN NEW;
    END IF;
    IF OLD.gonderen_id IS NULL AND NEW.gonderen_id IS NOT NULL AND OLD.pdf_ozeti IS NOT NULL
       AND NEW.onaylayan_id = OLD.onaylayan_id AND NEW.onaylandi = OLD.onaylandi
       AND NEW.onaylayan_unvan IS NOT DISTINCT FROM OLD.onaylayan_unvan
       AND NEW.pdf_ozeti = OLD.pdf_ozeti AND NEW.pdf_ureten_id = OLD.pdf_ureten_id AND NEW.pdf_uretildi = OLD.pdf_uretildi
       AND NEW.musteri_karari IS NULL THEN
      RETURN NEW;
    END IF;
    IF OLD.musteri_karari IS NULL AND NEW.musteri_karari IS NOT NULL AND OLD.gonderen_id IS NOT NULL
       AND NEW.gonderen_id = OLD.gonderen_id AND NEW.gonderme = OLD.gonderme
       AND NEW.onaylayan_id = OLD.onaylayan_id AND NEW.onaylandi = OLD.onaylandi
       AND NEW.onaylayan_unvan IS NOT DISTINCT FROM OLD.onaylayan_unvan
       AND NEW.pdf_ozeti = OLD.pdf_ozeti AND NEW.pdf_ureten_id = OLD.pdf_ureten_id AND NEW.pdf_uretildi = OLD.pdf_uretildi THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'kalite_merkezi_ppap_paketi tablosuna yalnız ekleme yapılır (onay, PDF, gönderim ve müşteri kararı bir kez yazılır)';
END $$;
