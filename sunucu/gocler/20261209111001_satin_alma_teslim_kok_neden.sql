-- 4324: zamanında ya da tam teslim edilmeyen satın alma sipariş satırının kök nedeni (kod listesi paylasilan/sozlesme/gecikme-nedenleri.ts).
-- Anahtar satırın doğal anahtarıdır (talep, teklif, kalem), yabancı anahtar değildir: satır yeniden yazılsa da kök neden kalır.
-- Termin kayıt anındaki kopyadır; bugünkü terminle tutmazsa ekran "termin değişti" der.
CREATE TABLE satin_alma_teslim_kok_neden (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  talep_id uuid NOT NULL,
  teklif_id uuid NOT NULL,
  kalem_id uuid NOT NULL,
  termin date NOT NULL,
  kod text NOT NULL CONSTRAINT satin_alma_teslim_kok_neden_kod CHECK (kod ~ '^[a-z]{1,30}$'),
  aciklama text CONSTRAINT satin_alma_teslim_kok_neden_aciklama CHECK (btrim(aciklama) = aciklama AND length(aciklama) BETWEEN 1 AND 500),
  yazan_id int NOT NULL CONSTRAINT satin_alma_teslim_kok_neden_yazan REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT satin_alma_teslim_kok_neden_diger CHECK (kod <> 'diger' OR aciklama IS NOT NULL),
  CONSTRAINT satin_alma_teslim_kok_neden_tek UNIQUE (talep_id, teklif_id, kalem_id)
);
