-- 4507: talebin satın almada işleme alındığı an ve kişi ("Talepte", "İşlemde", "İşleme alınmadı"); var olan talepler boş kalır.
ALTER TABLE satin_alma_talep
  ADD COLUMN inceleme_zamani timestamptz,
  ADD COLUMN inceleyen_kisi_id int REFERENCES kisi (id),
  ADD CONSTRAINT satin_alma_talep_inceleme_butun CHECK ((inceleme_zamani IS NULL) = (inceleyen_kisi_id IS NULL));
