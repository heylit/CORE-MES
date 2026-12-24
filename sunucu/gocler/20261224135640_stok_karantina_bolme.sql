-- 4877: hatalı parçanın lotu bölününce eski lot iptal olur, yerine geçen lotlar onu gösterir: eski etiket okutulunca bugün geçerli olanlar
-- söylenir. Yalnız ekleme; var olan satırlar yazılmaz.
ALTER TABLE stok_refakat_partisi
  ADD COLUMN bolunen_refakat_partisi_id int REFERENCES stok_refakat_partisi,
  ADD CONSTRAINT stok_refakat_partisi_bolunen_kendisi CHECK (bolunen_refakat_partisi_id <> id);
CREATE INDEX stok_refakat_partisi_bolunen_idx ON stok_refakat_partisi (bolunen_refakat_partisi_id);
