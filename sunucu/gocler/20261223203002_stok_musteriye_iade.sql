-- 4892: karantinadaki müşteri iadesinin müşteriye geri gönderilmesi kendi çıkış nedeniyle yazılır; tedarikçiye iade ve sevk değildir.
ALTER TABLE stok_hareketi DROP CONSTRAINT stok_hareketi_cikis_nedeni;
ALTER TABLE stok_hareketi ADD CONSTRAINT stok_hareketi_cikis_nedeni CHECK (
  (tur = 'cikis') = (cikis_nedeni IS NOT NULL)
  AND (cikis_nedeni IS NULL OR cikis_nedeni IN ('uretime_sarf', 'sevk', 'fire', 'numune', 'diger', 'tedarikci_iade', 'musteriye_iade'))
);
