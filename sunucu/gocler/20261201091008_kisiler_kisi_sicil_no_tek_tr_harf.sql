-- kisi_sicil_no_tek: lower() Turkce yerel ayarda I'yi i'ye degil ı'ya cevirir; "ORN-I" ile "orn-i" ayri sayiliyordu (4045).
-- Turkce buyuk harfler (I, İ, ı, Ş, Ğ, Ü, Ö, Ç) once translate ile kucuge cekilir; sonuc veritabaninin harmanlama ayarina bagli degildir.
-- Bu harmanlamada ayni sayilan kayit varsa goc veriye dokunmadan durur ve kimlikleri yazar; kayitlar elle ayrilip goc yeniden kosulur.
DO $$
DECLARE
  ciftler text;
BEGIN
  SELECT string_agg(idler, '; ') INTO ciftler FROM (
    SELECT string_agg(id::text, ', ' ORDER BY id) AS idler
    FROM kisi WHERE sicil_no IS NOT NULL
    GROUP BY lower(translate(sicil_no, 'IİıŞĞÜÖÇ', 'iiişğüöç'))
    HAVING count(*) > 1
  ) c;
  IF ciftler IS NOT NULL THEN
    RAISE EXCEPTION 'Buyuk/kucuk harf farkiyla ayni adli kisi sicil no kayitlari var (kisi id): %. Adlari ayirip gocu yeniden calistirin.', ciftler;
  END IF;
END $$;

DROP INDEX kisi_sicil_no_tek;
CREATE UNIQUE INDEX kisi_sicil_no_tek ON kisi (lower(translate(sicil_no, 'IİıŞĞÜÖÇ', 'iiişğüöç'))) WHERE sicil_no IS NOT NULL;
