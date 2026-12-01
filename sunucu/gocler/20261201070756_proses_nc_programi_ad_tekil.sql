-- Türkçe yerel ayarda lower('I') = 'ı' olduğu için aynı adın büyük ve küçük harfli yazımı ayrı sayılıyordu. I, İ ve ı önce i'ye çevrilir,
-- sonra lower: yerel ayardan bağımsız olur ve Ş, Ü, Ö, Ç, Ğ gibi ASCII dışı harfler de küçülür (COLLATE "C" yalnız ASCII'yi küçültürdü).
DO $$
DECLARE
  sayi int;
BEGIN
  SELECT count(*) INTO sayi FROM (
    SELECT 1 FROM proses_nc_programi WHERE durum <> 'eski'
    GROUP BY malzeme_id, op_no, coalesce(upper(btrim(cizim_revizyon_kodu)), ''), lower(translate(ad, 'İIı', 'iii'))
    HAVING count(*) > 1
  ) t;
  IF sayi > 0 THEN
    RAISE EXCEPTION 'proses_nc_programi: % grupta ayni adli gecerli program var; birini eski yapin ya da adini degistirin, sonra goc yeniden kosulur.', sayi;
  END IF;
END $$;

DROP INDEX proses_nc_programi_ad_tekil;
CREATE UNIQUE INDEX proses_nc_programi_ad_tekil
  ON proses_nc_programi (malzeme_id, op_no, (coalesce(upper(btrim(cizim_revizyon_kodu)), '')), lower(translate(ad, 'İIı', 'iii'))) WHERE durum <> 'eski';
