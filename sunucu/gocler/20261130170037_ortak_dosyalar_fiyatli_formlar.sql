-- 4026 a (30.11): fiyatlı teklif ve sipariş PDF'leri kayıt klasörünün özel düzeyli "Fiyatlı formlar" alt klasörüne gider; sistem açar.
-- kaynak_id üst klasörün (sipariş, RFQ ya da müşteri klasörü) kimliğidir: her kayıt klasöründe tek "Fiyatlı formlar".
ALTER TABLE ortak_dosyalar_klasor
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri
    CHECK (kaynak_tur IN ('kok', 'firmasiz-projeler', 'firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq', 'rfq-anlasma', 'fiyatli-formlar')),
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_butun,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_butun CHECK (
    kaynak_tur IS NULL AND kaynak_id IS NULL
    OR kaynak_tur IN ('kok', 'firmasiz-projeler') AND kaynak_id IS NULL
    OR kaynak_tur IN ('firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq', 'rfq-anlasma', 'fiyatli-formlar') AND kaynak_id IS NOT NULL
  );
