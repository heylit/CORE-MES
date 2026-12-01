-- raci_faaliyeti_ad_tekil: lower() Turkce yerel ayarda I'yi i'ye degil ı'ya cevirir; "ORN-I" ile "orn-i" ayri sayiliyordu (4045).
-- Turkce buyuk harfler (I, İ, ı, Ş, Ğ, Ü, Ö, Ç) once translate ile kucuge cekilir; sonuc veritabaninin harmanlama ayarina bagli degildir.
-- Bu harmanlamada ayni sayilan kayit varsa goc veriye dokunmadan durur ve kimlikleri yazar; kayitlar elle ayrilip goc yeniden kosulur.
DO $$
DECLARE
  ciftler text;
BEGIN
  SELECT string_agg(idler, '; ') INTO ciftler FROM (
    SELECT string_agg(id::text, ', ' ORDER BY id) AS idler
    FROM raci_faaliyeti
    GROUP BY lower(translate(btrim(ad), 'IİıŞĞÜÖÇ', 'iiişğüöç'))
    HAVING count(*) > 1
  ) c;
  IF ciftler IS NOT NULL THEN
    RAISE EXCEPTION 'Buyuk/kucuk harf farkiyla ayni adli RACI faaliyeti kayitlari var (raci_faaliyeti id): %. Adlari ayirip gocu yeniden calistirin.', ciftler;
  END IF;
END $$;

DROP INDEX raci_faaliyeti_ad_tekil;
CREATE UNIQUE INDEX raci_faaliyeti_ad_tekil ON raci_faaliyeti (lower(translate(btrim(ad), 'IİıŞĞÜÖÇ', 'iiişğüöç')));
