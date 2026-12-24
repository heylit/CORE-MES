-- 4868 (D3): aynı gözdeki aynı lot iki isteğe iki satırla gider; istek satırın kimliğindedir, bağı başka istekle karışıp düşmez.
-- stok_sepet_satiri dolu olabilir: tekilliğe istek eklenir, satırlar değişmez. Yeni kural eskisinden geniştir, var olan satır çarpmaz.
-- Geri dönüşte eski tekillik kurulmadan önce aynı lotun ve kartın fazla satırı birleştirilir.
ALTER TABLE stok_sepet_satiri
  DROP CONSTRAINT stok_sepet_satiri_tek,
  ADD CONSTRAINT stok_sepet_satiri_tek UNIQUE NULLS NOT DISTINCT (kisi_id, malzeme_id, kaynak_konum_id, parti_id, refakat_partisi_id, istek_id);
