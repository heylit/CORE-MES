-- Aynı parçaya numaranın yeniden yazılması birim geçmişinde ayrı bir olaydır (kart 4959). Yalnız izinli değerler genişler; satır değişmez.
ALTER TABLE markalama_birim_olayi
  DROP CONSTRAINT markalama_birim_olayi_olay_degeri,
  ADD CONSTRAINT markalama_birim_olayi_olay_degeri
    CHECK (olay IN ('markalandi', 'hatali_markalama', 'yeniden_yazildi', 'dogrulandi', 'red', 'rework', 'kabul', 'hurda'));
