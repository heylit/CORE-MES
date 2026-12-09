-- 4217 D2b-2: Logo'daki grubun ayrılması iki aşamalıdır (önce Logo fişi iptal, sonra ayırma). Ayırmayı isteyen kişi ve not iptal
-- sonucu gelene kadar grupta durur. Yalnız ekler: var olan satırlarda ikisi de boştur.
ALTER TABLE satin_alma_siparis_grubu
  ADD COLUMN ayirma_kisi_id int CONSTRAINT satin_alma_siparis_grubu_ayirma_kisi REFERENCES kisi,
  ADD COLUMN ayirma_notu text CONSTRAINT satin_alma_siparis_grubu_ayirma_notu CHECK (ayirma_notu IS NULL OR length(ayirma_notu) <= 500),
  ADD CONSTRAINT satin_alma_siparis_grubu_ayirma_istegi CHECK (logo_iptal_durumu IS NULL OR ayirma_kisi_id IS NOT NULL);
