-- Montaj tüketimi parça parça yazılır ve geri alınır (4620 D7b): tüketim satırı sarf hareketine bağlanır, geri alma aynı miktarı
-- eksiyle yazar; bağ başına tek satır. Yalnız şema genişler, var olan satır değişmez; geri dönüş ileri yönlü yeni göçle.
ALTER TABLE stok_uretim_lotu_soyu ADD COLUMN hareket_id bigint CONSTRAINT stok_uretim_lotu_soyu_hareket_var REFERENCES stok_hareketi;
ALTER TABLE stok_uretim_lotu_soyu ADD CONSTRAINT stok_uretim_lotu_soyu_hareket_tek UNIQUE (hareket_id);
ALTER TABLE stok_uretim_lotu_soyu ADD CONSTRAINT stok_uretim_lotu_soyu_tuketim_hareketli CHECK (tur <> 'tuketim' OR hareket_id IS NOT NULL);
ALTER TABLE stok_uretim_lotu_soyu DROP CONSTRAINT stok_uretim_lotu_soyu_miktar_pozitif;
ALTER TABLE stok_uretim_lotu_soyu ADD CONSTRAINT stok_uretim_lotu_soyu_miktar_pozitif CHECK (miktar > 0 OR (tur = 'tuketim' AND miktar < 0));
ALTER TABLE stok_uretim_lotu_soyu DROP CONSTRAINT stok_uretim_lotu_soyu_tek;
CREATE UNIQUE INDEX stok_uretim_lotu_soyu_tek ON stok_uretim_lotu_soyu (ust_refakat_partisi_id, alt_refakat_partisi_id, tur) WHERE tur <> 'tuketim';
