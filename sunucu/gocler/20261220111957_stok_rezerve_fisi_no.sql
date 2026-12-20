-- 4638 D2 (karar 4638 a, madde 6-7): mal kabulün emre ayırması numaralı Rezerve fişidir. Yalnız ekleme: boş belge_no sütunu; var olan
-- kayıtlar boş kalır, yazılmaz (tablo yalnız eklemedir, sütun eklemek satır güncellemez). Bir fiş birden çok satırdır (malzeme ve emir
-- başına); numara tekil değil. Dizin yok: onay yalnız sütun içindir.
ALTER TABLE stok_rezerve_kaydi ADD COLUMN belge_no text CONSTRAINT stok_rezerve_kaydi_belge_no_dolu CHECK (belge_no IS NULL OR btrim(belge_no) <> '');
