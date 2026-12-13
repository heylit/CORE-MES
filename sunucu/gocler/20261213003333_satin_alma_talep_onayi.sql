-- 4416 a: talep onayı açıkken yeni talep satın almaya düşmeden önce onaylanır; saklanan duruma yalnız talep_onayda eklenir.
-- Kısıtlar aynı adla yeniden kurulur, yalnız genişler: var olan satırlar değişmez.
ALTER TABLE satin_alma_talep DROP CONSTRAINT satin_alma_talep_durum;
ALTER TABLE satin_alma_talep ADD CONSTRAINT satin_alma_talep_durum
  CHECK (durum IN ('taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda', 'siparis_verildi', 'teslim_alindi', 'iptal'));
ALTER TABLE satin_alma_talep DROP CONSTRAINT satin_alma_talep_iptal_oncesi_durum;
ALTER TABLE satin_alma_talep ADD CONSTRAINT satin_alma_talep_iptal_oncesi_durum
  CHECK (iptal_oncesi_durum IN ('taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda', 'siparis_verildi'));

-- Talep onayı defteri: gönderim, onay ve ret sırayla eklenir; son kayıt talebin onaydaki hâlini söyler. Değişmez, silinmez;
-- kaydı olan talep de silinmez (iptal edilir).
CREATE TABLE satin_alma_talep_onayi (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  talep_id uuid NOT NULL CONSTRAINT satin_alma_talep_onayi_talep_fk REFERENCES satin_alma_talep,
  tur text NOT NULL CONSTRAINT satin_alma_talep_onayi_tur CHECK (tur IN ('gonder', 'onay', 'ret')),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  notlar text NOT NULL DEFAULT '' CONSTRAINT satin_alma_talep_onayi_notlar CHECK (length(notlar) <= 1000),
  vekalet_id int CONSTRAINT satin_alma_talep_onayi_vekalet_fk REFERENCES kisi_vekaleti,
  CONSTRAINT satin_alma_talep_onayi_ret_notu CHECK (tur <> 'ret' OR btrim(notlar) <> ''),
  CONSTRAINT satin_alma_talep_onayi_vekalet_karar CHECK (vekalet_id IS NULL OR tur <> 'gonder')
);
CREATE INDEX satin_alma_talep_onayi_talep ON satin_alma_talep_onayi (talep_id, id);
CREATE TRIGGER satin_alma_talep_onayi_yalniz_ekleme BEFORE UPDATE OR DELETE ON satin_alma_talep_onayi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
