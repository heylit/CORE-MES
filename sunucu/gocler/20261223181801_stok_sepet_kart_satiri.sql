-- 4817 (karar a): aynı gözdeki aynı lot iki emrin kartıyla birlikte sepete girer; her kart kendi satırıdır.
-- stok_sepet_satiri dolu olabilir: tekilliğe kart eklenir, satırlar değişmez. Yeni kural eskisinden geniştir, var olan satır çarpmaz.
-- Geri dönüşte eski tekillik kurulmadan önce aynı lotun fazla satırı birleştirilir.
ALTER TABLE stok_sepet_satiri
  DROP CONSTRAINT stok_sepet_satiri_tek,
  ADD CONSTRAINT stok_sepet_satiri_tek UNIQUE NULLS NOT DISTINCT (kisi_id, malzeme_id, kaynak_konum_id, parti_id, refakat_partisi_id);
