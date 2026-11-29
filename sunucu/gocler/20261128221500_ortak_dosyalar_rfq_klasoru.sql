-- 3829 dilim 2b: satış RFQ belgeleri Ortak Dosyalar'da. Müşteri klasörünün altında tek "Satış RFQ" klasörü (kaynak firma) ve
-- her RFQ'ya bir klasör (kaynak RFQ). Yalnız izin verilen değerler genişler; dolu satır değişmez, yeni değer eski satırlarda yoktur.
ALTER TABLE ortak_dosyalar_klasor
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri
    CHECK (kaynak_tur IN ('kok', 'firmasiz-projeler', 'firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq')),
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_butun,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_butun CHECK (
    kaynak_tur IS NULL AND kaynak_id IS NULL
    OR kaynak_tur IN ('kok', 'firmasiz-projeler') AND kaynak_id IS NULL
    OR kaynak_tur IN ('firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq') AND kaynak_id IS NOT NULL
  );

ALTER TABLE ortak_dosyalar_acilamayan
  DROP CONSTRAINT ortak_dosyalar_acilamayan_tur_degeri,
  ADD CONSTRAINT ortak_dosyalar_acilamayan_tur_degeri CHECK (kaynak_tur IN ('firma', 'siparis', 'proje', 'rfq'));
