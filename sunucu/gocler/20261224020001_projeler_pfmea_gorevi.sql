-- PFMEA aksiyonundan açılan görev projesizdir (4967 PR-2): görev hangi parçanın PFMEA'sından geldiğini bilir ve oraya bağlanır.
-- Yalnız boş olabilen sütun eklenir ve projesiz görev kısıtı gevşer; var olan görev değişmez.
ALTER TABLE projeler_gorev ADD COLUMN pfmea_malzeme_no int,
  DROP CONSTRAINT projeler_gorev_projesiz_toplanti,
  ADD CONSTRAINT projeler_gorev_projesiz_kaynakli CHECK (proje_id IS NOT NULL OR toplanti_aksiyon_id IS NOT NULL OR pfmea_malzeme_no IS NOT NULL);
