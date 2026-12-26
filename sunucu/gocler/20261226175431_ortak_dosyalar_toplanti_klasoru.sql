-- 4146 (4129-5; KARAR 4129 md1 a): toplantının işaretli çizim kopyaları Ortak Dosyalar'da toplantı klasörüne düşer; sistem açar.
-- toplantilar: kaynak_id yoksa üst düzeydeki kök, varsa üstündeki kayıt klasörünün kimliği. toplanti-yili: kaynak_id yıldır (kökün
-- altında). toplanti: kaynak_id toplantı kimliğidir. Yalnız kısıt genişler; satır değişmez.
ALTER TABLE ortak_dosyalar_klasor
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri
    CHECK (kaynak_tur IN (
      'kok', 'firmasiz-projeler', 'firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq', 'rfq-anlasma', 'fiyatli-formlar',
      'form-sablonlari', 'form-bolumu', 'satin-alma-kok', 'satin-alma-talebi', 'kalite-gkk-kok', 'kalite-gkk-ay',
      'toplantilar', 'toplanti-yili', 'toplanti'
    )),
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_butun,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_butun CHECK (
    kaynak_tur IS NULL AND kaynak_id IS NULL AND kaynak_anahtar IS NULL
    OR kaynak_tur IN ('kok', 'firmasiz-projeler', 'form-sablonlari', 'satin-alma-kok', 'kalite-gkk-kok') AND kaynak_id IS NULL AND kaynak_anahtar IS NULL
    OR kaynak_tur = 'toplantilar' AND kaynak_anahtar IS NULL
    OR kaynak_tur IN ('firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq', 'rfq-anlasma', 'fiyatli-formlar', 'form-bolumu', 'kalite-gkk-ay',
      'toplanti-yili', 'toplanti') AND kaynak_id IS NOT NULL AND kaynak_anahtar IS NULL
    OR kaynak_tur = 'satin-alma-talebi' AND kaynak_id IS NULL AND kaynak_anahtar IS NOT NULL
  );
