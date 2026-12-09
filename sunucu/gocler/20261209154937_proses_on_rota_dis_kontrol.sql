-- 4298: GKK ve kaynağında muayene ön rotada dış operasyon olarak seçilir; rotaya dış kontrol adımı olarak geçer. Kısıt yalnız genişler.
ALTER TABLE proses_on_rota_operasyonu
  DROP CONSTRAINT proses_on_rota_operasyonu_dis_tur,
  ADD CONSTRAINT proses_on_rota_operasyonu_dis_tur CHECK (dis_tur IN ('isil-islem', 'yuzey-kaplama', 'diger', 'gkk', 'kaynaginda-muayene'));
