-- 4324: zamanında ya da tam teslim edilmeyen müşteri sipariş satırının kök nedeni (kod listesi paylasilan/sozlesme/gecikme-nedenleri.ts).
-- Anahtar kaleme yabancı anahtar değildir: taslak düzenlemede kalem ve takvim silinip yeniden yazılır, kök neden kaybolmamalıdır.
-- Termin kayıt anındaki kopyadır; bugünkü terminle tutmazsa ekran "termin değişti" der. takvim_sira 0 = takvimsiz kalem.
CREATE TABLE siparisler_teslim_kok_neden (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  siparis_id int NOT NULL CONSTRAINT siparisler_teslim_kok_neden_siparis REFERENCES siparisler_siparis (id) ON DELETE CASCADE,
  kalem_sira int NOT NULL CONSTRAINT siparisler_teslim_kok_neden_kalem_sira CHECK (kalem_sira >= 1),
  takvim_sira int NOT NULL DEFAULT 0 CONSTRAINT siparisler_teslim_kok_neden_takvim_sira CHECK (takvim_sira BETWEEN 0 AND 50),
  termin date NOT NULL,
  kod text NOT NULL CONSTRAINT siparisler_teslim_kok_neden_kod CHECK (kod ~ '^[a-z]{1,30}$'),
  aciklama text CONSTRAINT siparisler_teslim_kok_neden_aciklama CHECK (btrim(aciklama) = aciklama AND length(aciklama) BETWEEN 1 AND 500),
  yazan_id int NOT NULL CONSTRAINT siparisler_teslim_kok_neden_yazan REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT siparisler_teslim_kok_neden_diger CHECK (kod <> 'diger' OR aciklama IS NOT NULL),
  CONSTRAINT siparisler_teslim_kok_neden_tek UNIQUE (siparis_id, kalem_sira, takvim_sira)
);
