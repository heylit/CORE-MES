-- 4851 D4: SmartES'ten gelen adet, tezgâhta terminal işi çalışırken üretilmiş olabilirse kendiliğinden yazılmaz; hangi terminal işiyle
-- çakıştığını taşıyarak kişi kararı bekler. Yalnız ekler: var olan satırların değeri değişmez.
ALTER TABLE smartes_is_emri_durumu
  -- Adedin son okunduğu an: sonraki farkın üretilmiş olabileceği aralık buradan başlar. Göçten önce okunmuş satırda boştur.
  ADD COLUMN adet_okuma timestamptz;

ALTER TABLE smartes_adet_onayi
  ADD COLUMN pencere_bas timestamptz,
  -- "Yazma, terminalde sayıldı" kararından sonra da kalır: o adet SmartES ile CORE farkından bununla düşülür.
  ADD COLUMN terminal_is_emri_id int REFERENCES uretim_emirleri_is_emri;
ALTER TABLE smartes_adet_onayi DROP CONSTRAINT smartes_adet_onayi_bekleme;
ALTER TABLE smartes_adet_onayi ADD CONSTRAINT smartes_adet_onayi_bekleme
  CHECK (bekleme IS NULL OR bekleme IN ('kisi-eslenmedi', 'fire-eslenmedi', 'eksi-fark', 'terminal-isi'));
ALTER TABLE smartes_adet_onayi ADD CONSTRAINT smartes_adet_onayi_terminal_isi CHECK (bekleme IS DISTINCT FROM 'terminal-isi' OR terminal_is_emri_id IS NOT NULL);
