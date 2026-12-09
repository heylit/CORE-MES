-- 4280 (dilim 1, yalnız ekleyen göç): emirde alternatif seçimi müşteri onayına dayanıyorsa onay ve onaydan düşülen miktar ikamede durur.
-- onay_id yabancı anahtarsızdır (onay silinmez, iz kalır; 4103 kalıbı). Var olan satırlar boş kalır.
ALTER TABLE uretim_emirleri_bilesen_ikamesi
  ADD COLUMN onay_id int,
  ADD COLUMN miktar numeric(14, 3) CONSTRAINT uretim_emirleri_bilesen_ikamesi_miktar CHECK (miktar > 0),
  ADD CONSTRAINT uretim_emirleri_bilesen_ikamesi_onay_miktari CHECK (onay_id IS NULL OR miktar IS NOT NULL);
