-- Süre önerisi (4407, CAPP K3): ön rota operasyonuna uygulanan önerinin değeri; mühendis sonra elle değiştirse de kalır. Önerinin ölçülen
-- süreden sapması bununla ölçülür (1195 c'nin "sapma" koşulu). İstemci beyanıdır. Boş: öneri kullanılmadı ya da göçten önceki kayıt.
ALTER TABLE proses_on_rota_operasyonu
  ADD COLUMN onerilen_ayar_dk numeric(10, 2) CONSTRAINT proses_on_rota_operasyonu_onerilen_ayar_dk CHECK (onerilen_ayar_dk >= 0),
  ADD COLUMN onerilen_birim_dk numeric(10, 2) CONSTRAINT proses_on_rota_operasyonu_onerilen_birim_dk CHECK (onerilen_birim_dk > 0);
