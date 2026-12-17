-- 4589 b (17.12): GKK formu PDF'i kökteki "Giriş kontrolü (GKK)" klasörünün ay alt klasörlerine (yıl*100+ay, örnek 202612) sistemce
-- yazılır. Yazılamayan GKK, mal kabul satırı kimliğiyle "Açılamayan klasörler"e düşer (aynı aydaki eksik GKK'lar ayrı satır).
-- Var olan satır değişmez: kısıtlar yalnız genişler.
ALTER TABLE ortak_dosyalar_klasor
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri
    CHECK (kaynak_tur IN (
      'kok', 'firmasiz-projeler', 'firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq', 'rfq-anlasma', 'fiyatli-formlar',
      'form-sablonlari', 'form-bolumu', 'satin-alma-kok', 'satin-alma-talebi', 'kalite-gkk-kok', 'kalite-gkk-ay'
    )),
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_butun,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_butun CHECK (
    kaynak_tur IS NULL AND kaynak_id IS NULL AND kaynak_anahtar IS NULL
    OR kaynak_tur IN ('kok', 'firmasiz-projeler', 'form-sablonlari', 'satin-alma-kok', 'kalite-gkk-kok') AND kaynak_id IS NULL AND kaynak_anahtar IS NULL
    OR kaynak_tur IN ('firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq', 'rfq-anlasma', 'fiyatli-formlar', 'form-bolumu', 'kalite-gkk-ay')
      AND kaynak_id IS NOT NULL AND kaynak_anahtar IS NULL
    OR kaynak_tur = 'satin-alma-talebi' AND kaynak_id IS NULL AND kaynak_anahtar IS NOT NULL
  );

ALTER TABLE ortak_dosyalar_acilamayan
  DROP CONSTRAINT ortak_dosyalar_acilamayan_tur_degeri,
  ADD CONSTRAINT ortak_dosyalar_acilamayan_tur_degeri CHECK (kaynak_tur IN ('firma', 'siparis', 'proje', 'rfq', 'satin-alma-talebi', 'kalite-gkk'));
