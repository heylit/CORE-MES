-- 4508: teklif isteği kalem bazlıdır; her tedarikçiye talebin bütün kalemleri gitmeyebilir. Eski istekler (kalem_secimli false) bütün kalemleri kapsar;
-- seçimli istekte satırlar tek doğrudur, satırsız seçimli istek "hepsi" sayılmaz.
ALTER TABLE satin_alma_teklif_istegi ADD COLUMN kalem_secimli boolean NOT NULL DEFAULT false;

CREATE TABLE satin_alma_teklif_istegi_kalemi (
  talep_id uuid NOT NULL,
  firma_id int NOT NULL,
  kalem_id uuid NOT NULL,
  -- Kalemin firmaya ilk gittiği gün; sonradan eklenen kalemin cevapsız sayacı kendi gönderiminden başlar.
  gonderim date,
  PRIMARY KEY (talep_id, firma_id, kalem_id),
  CONSTRAINT satin_alma_teklif_istegi_kalemi_istek FOREIGN KEY (talep_id, firma_id)
    REFERENCES satin_alma_teklif_istegi (talep_id, firma_id) ON DELETE CASCADE,
  CONSTRAINT satin_alma_teklif_istegi_kalemi_kalem FOREIGN KEY (talep_id, kalem_id)
    REFERENCES satin_alma_talep_kalemi (talep_id, id) ON DELETE CASCADE
);
