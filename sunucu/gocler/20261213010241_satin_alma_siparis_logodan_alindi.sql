-- 4419: Logo'da açılıp CORE'a alınan satın alma siparişi işaretlenir; Logo'ya hiçbir kuyrukla geri yazılmaz (açıldığı taraf ana, karar 4419 Madde 1 a).
ALTER TABLE satin_alma_siparis
  ADD COLUMN logodan_alindi boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT satin_alma_siparis_logodan_alindi_logo CHECK (NOT logodan_alindi OR logo_kayit_no IS NOT NULL);
