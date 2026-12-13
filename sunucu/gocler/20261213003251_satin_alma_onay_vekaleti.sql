-- 4415 a: vekil onayı hangi vekaletle verdiğini taşır ("vekaleten X adına"). Eski satırlar boş kalır; veri dönüşmez.
ALTER TABLE satin_alma_onay
  ADD COLUMN vekalet_id int CONSTRAINT satin_alma_onay_vekalet_fk REFERENCES kisi_vekaleti;
CREATE INDEX satin_alma_onay_vekalet ON satin_alma_onay (vekalet_id) WHERE vekalet_id IS NOT NULL;

ALTER TABLE satin_alma_siparis_degisikligi
  ADD COLUMN vekalet_id int CONSTRAINT satin_alma_siparis_degisikligi_vekalet_fk REFERENCES kisi_vekaleti;
CREATE INDEX satin_alma_siparis_degisikligi_vekalet ON satin_alma_siparis_degisikligi (vekalet_id) WHERE vekalet_id IS NOT NULL;
