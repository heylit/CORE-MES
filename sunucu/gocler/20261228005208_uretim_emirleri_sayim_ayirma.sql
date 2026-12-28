-- 4877 D3c: ayrılan parçanın sayım satırları hangi ayırmaya ait olduğunu taşır; ilk parça kararı onları kapatmaz. Kayıt kalite
-- modülündedir, bağ kablolamadadır. Boş sütun: var olan satır değişmez.
ALTER TABLE uretim_sayimi
  ADD COLUMN ayirma_id int CONSTRAINT uretim_sayimi_ayirma_pozitif CHECK (ayirma_id > 0),
  ADD CONSTRAINT uretim_sayimi_ayirma_turu CHECK (ayirma_id IS NULL OR tur <> 'hurda');
CREATE INDEX uretim_sayimi_ayirma_idx ON uretim_sayimi (ayirma_id) WHERE ayirma_id IS NOT NULL;
