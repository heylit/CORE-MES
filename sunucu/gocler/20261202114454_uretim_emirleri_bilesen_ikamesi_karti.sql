-- 4103 (4089 a dilim 3, yalnız ekleyen göç): ikame hangi alternatif kartla kabul edildi. Satın alma teklif satırına dondurulan kartın
-- kimliği ve o anki adıyla özeti kopyalanır; kart sonradan değişse ya da silinse de ikamenin dayanağı okunur. Yabancı anahtar yok: kart
-- silinebilir, iz kalır. Var olan satırlar boş kalır (kartsız ya da 4103 öncesi ikame).
ALTER TABLE uretim_emirleri_bilesen_ikamesi
  ADD COLUMN alternatif_seti_id int,
  ADD COLUMN alternatif_karti text CONSTRAINT uretim_emirleri_bilesen_ikamesi_alternatif_karti
    CHECK (alternatif_karti IS NULL OR (btrim(alternatif_karti) <> '' AND length(alternatif_karti) <= 400));
