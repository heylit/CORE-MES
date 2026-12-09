-- 4248 E1b: Üretim akışında satırdaki Düzelt sayım satırını (terminal ya da elle) düzeltir; defter düzeltilen sayımı gösterir.
-- Yalnız sütun ekler ve kısıtı genişletir: düzeltme satırı ya bir elle girişi ya bir sayımı gösterir, ikisini birden değil. Veri dönüşmez.
ALTER TABLE uretim_emirleri_elle_hareket ADD COLUMN duzeltilen_sayim_id int REFERENCES uretim_sayimi;
ALTER TABLE uretim_emirleri_elle_hareket DROP CONSTRAINT uretim_emirleri_elle_hareket_duzeltme_nedenli;
ALTER TABLE uretim_emirleri_elle_hareket ADD CONSTRAINT uretim_emirleri_elle_hareket_duzeltme_nedenli
  CHECK (tur <> 'duzeltme' OR (neden IS NOT NULL AND num_nonnulls(duzeltilen_id, duzeltilen_sayim_id) = 1));
ALTER TABLE uretim_emirleri_elle_hareket ADD CONSTRAINT uretim_emirleri_elle_hareket_giriste_sayim_yok
  CHECK (tur <> 'uretim' OR duzeltilen_sayim_id IS NULL);
CREATE INDEX uretim_emirleri_elle_hareket_sayim_idx ON uretim_emirleri_elle_hareket (duzeltilen_sayim_id, id) WHERE duzeltilen_sayim_id IS NOT NULL;
