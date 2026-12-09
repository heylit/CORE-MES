-- 4321 a (D2): plan ihtiyacının gereken tarihi kayınca termin takibinde "İhtiyaç N gün ileri/öne kaydı" görünsün. Malzeme başına tek satır
-- (son ve önceki gereken tarih); yalnız plan canlıya alınırken satın almanın plan ihtiyacı yazımıyla aynı işlemde yazılır, okurken yazılmaz.
-- Planın artık istemediği malzemenin satırı silinir. son_bildirilen bildirim diliminin (D3) günde bir sınırı içindir. Yeni ve boş tablo.
CREATE TABLE satin_alma_ihtiyac_izi (
  malzeme_no int PRIMARY KEY CONSTRAINT satin_alma_ihtiyac_izi_malzeme REFERENCES malzeme_katalog_karti (no),
  son_gereken date NOT NULL,
  onceki_gereken date,
  degisim_zamani timestamptz NOT NULL DEFAULT now(),
  son_bildirilen timestamptz,
  CONSTRAINT satin_alma_ihtiyac_izi_degisti CHECK (onceki_gereken IS NULL OR onceki_gereken <> son_gereken)
);
