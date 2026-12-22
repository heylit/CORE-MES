-- 4680: talep kaleminin gelen malzemesi bağlı olduğu üretim emrine ayrılsın mı; talep eden işareti kaldırabilir. Varsayılan true: eski
-- kalemler bugünkü gibi emre ayrılır. Emirsiz kalemde etkisizdir.
ALTER TABLE satin_alma_talep_kalemi ADD COLUMN emre_rezerve boolean NOT NULL DEFAULT true;
