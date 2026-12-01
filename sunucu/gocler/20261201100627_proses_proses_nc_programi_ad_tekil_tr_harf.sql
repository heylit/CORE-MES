-- proses_nc_programi_ad_tekil: lower() Turkce yerel ayarda I'yi i'ye degil ı'ya cevirir; "ORN-I" ile "orn-i" ayri sayiliyordu (4045).
-- Turkce buyuk harfler (I, İ, ı, Ş, Ğ, Ü, Ö, Ç) once translate ile kucuge cekilir; sonuc veritabaninin harmanlama ayarina bagli degildir.
-- Bu harmanlamada ayni sayilan kayit varsa goc veriye dokunmadan durur ve kimlikleri yazar; kayitlar elle ayrilip goc yeniden kosulur.
DO $$
DECLARE
  ciftler text;
BEGIN
  SELECT string_agg(idler, '; ') INTO ciftler FROM (
    SELECT string_agg(id::text, ', ' ORDER BY id) AS idler
    FROM proses_nc_programi WHERE durum <> 'eski'
    GROUP BY malzeme_id, op_no, coalesce(upper(btrim(cizim_revizyon_kodu)), ''), lower(translate(ad, 'IİıŞĞÜÖÇ', 'iiişğüöç'))
    HAVING count(*) > 1
  ) c;
  IF ciftler IS NOT NULL THEN
    RAISE EXCEPTION 'Buyuk/kucuk harf farkiyla ayni adli gecerli NC programi kayitlari var (proses_nc_programi id): %. Adlari ayirip gocu yeniden calistirin.', ciftler;
  END IF;
END $$;

DROP INDEX proses_nc_programi_ad_tekil;
CREATE UNIQUE INDEX proses_nc_programi_ad_tekil ON proses_nc_programi (malzeme_id, op_no, (coalesce(upper(btrim(cizim_revizyon_kodu)), '')), lower(translate(ad, 'IİıŞĞÜÖÇ', 'iiişğüöç'))) WHERE durum <> 'eski';
