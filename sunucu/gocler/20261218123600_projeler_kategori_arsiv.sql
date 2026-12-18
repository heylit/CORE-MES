-- 4613 a: proje on bir sabit kategoriden birindedir; kod öneki müşteri projesinde (PRJ) müşterinin kısaltması, ötekilerde kategori
-- kodudur. 4612 a: proje kendiliğinden iptal olmaz; teklifi silinen bağsız proje arşive gider, arşivden geri alınır.
ALTER TABLE projeler_proje ADD COLUMN kategori text;

-- Var olan proje: firmalı ya da siparişli olan müşteri işidir (PRJ), öteki Diğer (DIG). Kod değişmez.
UPDATE projeler_proje SET kategori = CASE WHEN firma_id IS NOT NULL OR siparis_id IS NOT NULL THEN 'PRJ' ELSE 'DIG' END;
DO $$
BEGIN
  RAISE NOTICE 'projeler_proje kategori: PRJ %, DIG %',
    (SELECT count(*) FROM projeler_proje WHERE kategori = 'PRJ'), (SELECT count(*) FROM projeler_proje WHERE kategori = 'DIG');
END $$;

-- Varsayılan yalnız eski yazma yolları ve test kurulumu içindir; uygulamanın her açılışı kategoriyi açıkça yazar.
ALTER TABLE projeler_proje
  ALTER COLUMN kategori SET NOT NULL,
  ALTER COLUMN kategori SET DEFAULT 'DIG',
  ADD CONSTRAINT projeler_proje_kategori CHECK (kategori IN ('PRJ', 'SAT', 'ARG', 'URT', 'GAR', 'YAT', 'IDR', 'MUH', 'IKA', 'BLG', 'DIG')),
  ADD COLUMN arsiv boolean NOT NULL DEFAULT false;

CREATE INDEX projeler_proje_kategori_sirasi ON projeler_proje (kategori, id);
