-- İş emri SmartES'e kişi isteyince gider: istek satırı gönderim turunun iş listesidir ve kimin istediğinin izidir.
-- is_emri_id smartes_giden gibi bağsızdır: silinen adımın isteği adımın silinmesini engellemez, tur onu nedeniyle kapatır.
CREATE TABLE smartes_istek (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  is_emri_id int NOT NULL CONSTRAINT smartes_istek_is_emri_id CHECK (is_emri_id > 0),
  isteyen_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  durum text NOT NULL DEFAULT 'bekliyor' CONSTRAINT smartes_istek_durum CHECK (durum IN ('bekliyor', 'tamam', 'hata', 'dustu')),
  ileti text CONSTRAINT smartes_istek_ileti CHECK (ileti IS NULL OR (btrim(ileti) <> '' AND length(ileti) <= 2000)),
  kapanma timestamptz,
  CONSTRAINT smartes_istek_butun CHECK ((kapanma IS NULL) = (durum = 'bekliyor') AND (durum NOT IN ('hata', 'dustu') OR ileti IS NOT NULL))
);
-- Aynı düğmeye iki kez basmak ya da iki kişinin aynı anda göndermesi tek istek olur.
CREATE UNIQUE INDEX smartes_istek_acik ON smartes_istek (is_emri_id) WHERE durum = 'bekliyor';

-- Gönderilmiş iş emrinin SmartES'teki değerinden farkı ([{alan, eski, yeni, ana}]); fark yoksa boş.
ALTER TABLE smartes_giden ADD COLUMN fark jsonb CONSTRAINT smartes_giden_fark CHECK (fark IS NULL OR (jsonb_typeof(fark) = 'array' AND jsonb_array_length(fark) > 0));
