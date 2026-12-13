-- 4441 a madde 7: teklif formunda kalem başına istenen teslim tarihi ve forma özel açıklama kalıcıdır (e-posta PDF'i de basar); var olan satır boş kalır.
ALTER TABLE satin_alma_talep_kalemi
  ADD COLUMN form_istenen_teslim date,
  ADD COLUMN form_aciklama text CONSTRAINT satin_alma_kalem_form_aciklama CHECK (btrim(form_aciklama) <> '' AND length(form_aciklama) <= 500);
