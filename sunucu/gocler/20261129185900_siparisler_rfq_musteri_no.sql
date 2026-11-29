-- 3902: müşterinin kendi RFQ numarası. Yeni RFQ'da zorunludur (sözleşme); var olan RFQ'larda yoktur, bu yüzden sütun boş olabilir.
-- Yalnız ekleme: var olan satır değişmez.
ALTER TABLE siparisler_rfq
  ADD COLUMN musteri_rfq_no text CONSTRAINT siparisler_rfq_musteri_rfq_no
    CHECK (btrim(musteri_rfq_no) = musteri_rfq_no AND length(musteri_rfq_no) BETWEEN 1 AND 60);
