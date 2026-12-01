-- vardiya_ad_tekil_harfsiz: lower() Turkce yerel ayarda I'yi i'ye degil ı'ya cevirir; "ORN-I" ile "orn-i" ayri sayiliyordu (4045).
-- Turkce buyuk harfler (I, İ, ı, Ş, Ğ, Ü, Ö, Ç) once translate ile kucuge cekilir; sonuc veritabaninin harmanlama ayarina bagli degildir.
-- Bu harmanlamada ayni sayilan kayit varsa goc veriye dokunmadan durur ve kimlikleri yazar; kayitlar elle ayrilip goc yeniden kosulur.
DO $$
DECLARE
  ciftler text;
BEGIN
  SELECT string_agg(idler, '; ') INTO ciftler FROM (
    SELECT string_agg(id::text, ', ' ORDER BY id) AS idler
    FROM vardiya
    GROUP BY lower(translate(regexp_replace(btrim(ad), '\s+', ' ', 'g'), 'IİıŞĞÜÖÇ', 'iiişğüöç'))
    HAVING count(*) > 1
  ) c;
  IF ciftler IS NOT NULL THEN
    RAISE EXCEPTION 'Buyuk/kucuk harf farkiyla ayni adli vardiya kayitlari var (vardiya id): %. Adlari ayirip gocu yeniden calistirin.', ciftler;
  END IF;
END $$;

DROP INDEX vardiya_ad_tekil_harfsiz;
CREATE UNIQUE INDEX vardiya_ad_tekil_harfsiz ON vardiya (lower(translate(regexp_replace(btrim(ad), '\s+', ' ', 'g'), 'IİıŞĞÜÖÇ', 'iiişğüöç')));
