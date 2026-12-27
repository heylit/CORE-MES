-- Cep, kanal, işleme yönü ve serbest yüzey koşulları (4408, CAPP K4): iki kısıt yalnız genişler, yazılı kurallar değişmez.
ALTER TABLE proses_operasyon_kurali DROP CONSTRAINT proses_operasyon_kurali_kosul;
ALTER TABLE proses_operasyon_kurali ADD CONSTRAINT proses_operasyon_kurali_kosul CHECK (
  kosul IN ('tip', 'delik-ld', 'delik-cap-alti', 'delik-cap-ustu', 'dis-adayi', 'ic-radyus-alti', 'pah', 'havsa', 'metin', 'sertifika',
            'cep', 'cep-derinlik-orani', 'kanal', 'cevresel-kanal', 'isleme-yonu', 'serbest-yuzey'));
ALTER TABLE proses_operasyon_kurali DROP CONSTRAINT proses_operasyon_kurali_parametre;
ALTER TABLE proses_operasyon_kurali ADD CONSTRAINT proses_operasyon_kurali_parametre CHECK (
  (esik IS NOT NULL) = (kosul IN ('delik-ld', 'delik-cap-alti', 'delik-cap-ustu', 'ic-radyus-alti', 'cep-derinlik-orani', 'isleme-yonu', 'serbest-yuzey'))
  AND (deger IS NOT NULL) = (kosul IN ('tip', 'delik-ld', 'metin', 'sertifika')));
