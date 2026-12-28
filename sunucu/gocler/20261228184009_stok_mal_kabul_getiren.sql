-- 5416: malı kimin getirdiği kabul belgesinde durur (firma ya da bizim araç); bilinmiyorsa boştur ve kabulü durdurmaz. Araç ve şoför yalnız bizim aldığımızda yazılır.
ALTER TABLE stok_mal_kabul
  ADD COLUMN getiren text CONSTRAINT stok_mal_kabul_getiren_gecerli CHECK (getiren IN ('firma', 'biz')),
  ADD COLUMN getiren_arac_id int CONSTRAINT stok_mal_kabul_getiren_araci REFERENCES sevkiyat_araci (id),
  ADD COLUMN getiren_sofor_kisi_id int CONSTRAINT stok_mal_kabul_getiren_soforu REFERENCES kisi (id),
  ADD CONSTRAINT stok_mal_kabul_araci_bizden CHECK ((getiren_arac_id IS NULL AND getiren_sofor_kisi_id IS NULL) OR getiren IS NOT DISTINCT FROM 'biz');
CREATE INDEX stok_mal_kabul_getiren_araci_dizini ON stok_mal_kabul (getiren_arac_id) WHERE getiren_arac_id IS NOT NULL;
CREATE INDEX stok_mal_kabul_getiren_soforu_dizini ON stok_mal_kabul (getiren_sofor_kisi_id) WHERE getiren_sofor_kisi_id IS NOT NULL;
