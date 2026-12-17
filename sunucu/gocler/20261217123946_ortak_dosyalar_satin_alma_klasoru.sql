-- 4517 a (15.12): satın alma belgeleri (Teklif Talep Formu, Sipariş Emri, proforma) kökteki "Satın alma" klasörünün talep alt
-- klasörlerine sistemce yazılır. Talep kimliği uuid'dir; int kaynak_id taşımaz, kaynak_anahtar sütununda durur. Var olan satır
-- değişmez: yeni sütunlar boş başlar, kısıtlar yalnız genişler, tekil dizin bugünkü satırlar için aynı tekilliği verir.
ALTER TABLE ortak_dosyalar_klasor
  ADD COLUMN kaynak_anahtar uuid,
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri
    CHECK (kaynak_tur IN (
      'kok', 'firmasiz-projeler', 'firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq', 'rfq-anlasma', 'fiyatli-formlar',
      'form-sablonlari', 'form-bolumu', 'satin-alma-kok', 'satin-alma-talebi'
    )),
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_butun,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_butun CHECK (
    kaynak_tur IS NULL AND kaynak_id IS NULL AND kaynak_anahtar IS NULL
    OR kaynak_tur IN ('kok', 'firmasiz-projeler', 'form-sablonlari', 'satin-alma-kok') AND kaynak_id IS NULL AND kaynak_anahtar IS NULL
    OR kaynak_tur IN ('firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq', 'rfq-anlasma', 'fiyatli-formlar', 'form-bolumu')
      AND kaynak_id IS NOT NULL AND kaynak_anahtar IS NULL
    OR kaynak_tur = 'satin-alma-talebi' AND kaynak_id IS NULL AND kaynak_anahtar IS NOT NULL
  );

-- Eski dizin iki talep klasörünü (ikisinde de kaynak_id boş) çakıştırırdı; anahtar dizine girer.
DROP INDEX ortak_dosyalar_klasor_kaynak_tekil;
CREATE UNIQUE INDEX ortak_dosyalar_klasor_kaynak_tekil ON ortak_dosyalar_klasor
  (kaynak_tur, COALESCE(kaynak_id, 0), COALESCE(kaynak_anahtar, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE kaynak_tur IS NOT NULL;

-- Açılamayan satırı da talebi anahtarla tutar; birincil anahtar boş olabilen sütun taşımaz, tekillik dizindedir.
ALTER TABLE ortak_dosyalar_acilamayan
  DROP CONSTRAINT ortak_dosyalar_acilamayan_pkey;
ALTER TABLE ortak_dosyalar_acilamayan
  ADD COLUMN kaynak_anahtar uuid,
  ALTER COLUMN kaynak_id DROP NOT NULL,
  DROP CONSTRAINT ortak_dosyalar_acilamayan_tur_degeri,
  ADD CONSTRAINT ortak_dosyalar_acilamayan_tur_degeri CHECK (kaynak_tur IN ('firma', 'siparis', 'proje', 'rfq', 'satin-alma-talebi')),
  ADD CONSTRAINT ortak_dosyalar_acilamayan_kaynak_butun CHECK (
    kaynak_tur = 'satin-alma-talebi' AND kaynak_id IS NULL AND kaynak_anahtar IS NOT NULL
    OR kaynak_tur <> 'satin-alma-talebi' AND kaynak_id IS NOT NULL AND kaynak_anahtar IS NULL
  );
CREATE UNIQUE INDEX ortak_dosyalar_acilamayan_tekil ON ortak_dosyalar_acilamayan
  (kaynak_tur, COALESCE(kaynak_id, 0), COALESCE(kaynak_anahtar, '00000000-0000-0000-0000-000000000000'::uuid));
