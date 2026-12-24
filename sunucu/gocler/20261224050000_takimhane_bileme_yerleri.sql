-- 4968: aşınan takımın bileme beklediği ve bilendiği yer başka işin ara alanından ve fason firmasından ayrıdır; tür başına tek konum.
ALTER TABLE stok_konum
  DROP CONSTRAINT stok_konum_tur_degeri,
  ADD CONSTRAINT stok_konum_tur_degeri CHECK (tur IN ('raf_gozu', 'kabul', 'uretim_cikisi', 'depo_zemini', 'fason', 'istasyon', 'ara_alan', 'hurda', 'yolda',
    'oda', 'cam_oda', 'bolge', 'karantina', 'sevkiyat', 'palet', 'kisi', 'bileme_bekler', 'bilemede'));
CREATE UNIQUE INDEX stok_konum_takim_yeri_tek ON stok_konum (tur) WHERE tur IN ('bileme_bekler', 'bilemede');

-- İadenin sonucu takımın gideceği yeri belirler; eski iadede boştur, uydurulmaz.
ALTER TABLE stok_teslim
  ADD COLUMN iade_sonucu text CONSTRAINT stok_teslim_iade_sonucu CHECK (iade_sonucu IN ('bileme', 'hurda')),
  ADD CONSTRAINT stok_teslim_iade_sonucu_durumlu CHECK (iade_sonucu IS NULL OR (iade_durumu IN ('asinmis', 'kirik') AND iade_nedeni IS NOT NULL));
