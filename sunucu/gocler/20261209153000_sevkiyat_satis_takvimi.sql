-- 4323 D4a: siparişin emirsiz kalemi teslim takvimliyse sevk adayı takvim satırı başınadır; açılan sevk kalemi satırı tutar.
-- Yalnız ekler: var olan satırlar satırsızdır (kalemin en erken satırlarından düşülür). Yabancı anahtar yok (satis_siparis_satiri_id gibi,
-- modüller arası bağ Aşama 2'de); satır silinirse kalem satırsız sayılır.
ALTER TABLE sevkiyat_bekleyen
  ADD COLUMN satis_takvim_id int,
  ADD CONSTRAINT sevkiyat_bekleyen_satis_takvimi CHECK (satis_takvim_id IS NULL OR (kaynak = 'siparis' AND satis_siparis_satiri_id IS NOT NULL));
