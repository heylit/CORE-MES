-- 4102-5 b (01.12): yayınlanan form PDF'leri "Form şablonları" sistem kökünün bölüm alt klasörlerine düşer; sistem açar.
-- form-sablonlari: kökte tek klasör (kaynak_id yok). form-bolumu: kaynak_id formlar_kategori kimliğidir, üstü "Form şablonları".
-- Yalnız kısıt genişler; satır değişmez.
ALTER TABLE ortak_dosyalar_klasor
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri
    CHECK (kaynak_tur IN (
      'kok', 'firmasiz-projeler', 'firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq', 'rfq-anlasma', 'fiyatli-formlar',
      'form-sablonlari', 'form-bolumu'
    )),
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_butun,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_butun CHECK (
    kaynak_tur IS NULL AND kaynak_id IS NULL
    OR kaynak_tur IN ('kok', 'firmasiz-projeler', 'form-sablonlari') AND kaynak_id IS NULL
    OR kaynak_tur IN ('firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq', 'rfq-anlasma', 'fiyatli-formlar', 'form-bolumu') AND kaynak_id IS NOT NULL
  );
