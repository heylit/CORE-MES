-- 5450: proje talepte zorunlu olunca projesi olmayan alım yılın genel projesine yazılır. İşaretli talebin bedeli projeye değil genel gidere
-- gider; işaret talep yazılırken konur, bugüne kadar genel projeye yazılmış alımların ayı değişmesin diye eski satırlarda boştur.
ALTER TABLE satin_alma_talep ADD COLUMN genel_proje boolean NOT NULL DEFAULT false;
ALTER TABLE satin_alma_talep ADD CONSTRAINT satin_alma_talep_genel_proje CHECK (NOT genel_proje OR proje_id IS NOT NULL);
