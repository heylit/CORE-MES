-- 4205 D4: şablon kalemi tarihi APQP'nin SOP ya da PPAP sunum tarihinden geriye sayılabilir; kısıt yalnız genişler, var olan satır değişmez.
ALTER TABLE projeler_gorev_sablon_kalemi DROP CONSTRAINT projeler_gorev_sablon_kalemi_dayanak;
ALTER TABLE projeler_gorev_sablon_kalemi ADD CONSTRAINT projeler_gorev_sablon_kalemi_dayanak
  CHECK (dayanak IN ('baslangic', 'termin', 'sop', 'ppap'));
