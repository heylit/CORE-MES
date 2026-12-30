-- 5580: Sipariş Emri'nde yazan tedarikçi adresi, firmanın kayıtlı adreslerinden seçilir. Metin olarak saklanır: firma kartı sonradan
-- değişse de verilmiş siparişin belgesi değişmez. Boş: belgede adres yazmaz (eski siparişler olduğu gibi kalır).
ALTER TABLE satin_alma_siparis
  ADD COLUMN tedarikci_adresi text NOT NULL DEFAULT '' CONSTRAINT satin_alma_siparis_tedarikci_adresi CHECK (length(tedarikci_adresi) <= 900);
