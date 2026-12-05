-- 4207: Excel balonlama listesinin kontrol planında olmayan sütunları balona eklenir (hepsi boş olabilir, eski balon boş kalır) ve
-- özel karakteristik sınıfı Excel'in sınıflarına genişler (karar 4207 madde 2 a: CC, KK, SC, IC; Standart = boş). Veri değişmez.
ALTER TABLE kalite_merkezi_balon
  ADD COLUMN detay text CONSTRAINT kalite_merkezi_balon_detay CHECK (detay IS NULL OR (btrim(detay) <> '' AND length(detay) <= 40)),
  ADD COLUMN musteri_kodu text CONSTRAINT kalite_merkezi_balon_musteri_kodu CHECK (musteri_kodu IS NULL OR (btrim(musteri_kodu) <> '' AND length(musteri_kodu) <= 20)),
  ADD COLUMN tanim text CONSTRAINT kalite_merkezi_balon_tanim CHECK (tanim IS NULL OR (btrim(tanim) <> '' AND length(tanim) <= 120)),
  ADD COLUMN birim text CONSTRAINT kalite_merkezi_balon_birim CHECK (birim IS NULL OR birim IN ('mm', 'inc', 'derece', 'ra_um', 'nm')),
  ADD COLUMN datum text CONSTRAINT kalite_merkezi_balon_datum CHECK (datum IS NULL OR (btrim(datum) <> '' AND length(datum) <= 40)),
  ADD COLUMN adet int CONSTRAINT kalite_merkezi_balon_adet CHECK (adet IS NULL OR adet BETWEEN 1 AND 999),
  ADD COLUMN olcum_notu text CONSTRAINT kalite_merkezi_balon_olcum_notu CHECK (olcum_notu IS NULL OR (btrim(olcum_notu) <> '' AND length(olcum_notu) <= 300));

ALTER TABLE kalite_merkezi_karakteristik DROP CONSTRAINT kalite_merkezi_karakteristik_sinif;
ALTER TABLE kalite_merkezi_karakteristik
  ADD CONSTRAINT kalite_merkezi_karakteristik_sinif CHECK (sinif IS NULL OR sinif IN ('CC', 'KK', 'SC', 'IC'));
