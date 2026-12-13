-- Tedarikçi teklif tablosuna eklenince henüz sorulmamıştır: gönderim tarihi form indirilince ya da e-posta gidince yazılır (4450).
ALTER TABLE satin_alma_teklif_istegi ALTER COLUMN gonderim DROP NOT NULL;
