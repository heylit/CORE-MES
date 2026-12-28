-- Firması seçilmeden yazılan gidiş ve dönüş (5382). Satır değişmez; firma sonradan seçilince kayıt "firma sonradan seçildi" diye okunur.
ALTER TABLE uretim_emirleri_fason_hareketi
  ADD COLUMN firmasiz boolean NOT NULL DEFAULT false;
