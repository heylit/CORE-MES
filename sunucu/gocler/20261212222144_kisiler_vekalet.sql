-- Onay vekaleti (4421, karar 4415 a): onaycı tarih aralığıyla onay işlemini bir kişiye devreder. Yeni ve boş tablo;
-- var olan tabloya dokunulmaz. Satır silinmez, yalnız iptal edilir (iptal alanları bir kez yazılır, sürüm artar).
CREATE TABLE kisi_vekaleti (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  veren_kisi_id int NOT NULL CONSTRAINT kisi_vekaleti_veren_fk REFERENCES kisi,
  vekil_kisi_id int NOT NULL CONSTRAINT kisi_vekaleti_vekil_fk REFERENCES kisi,
  islem text NOT NULL CONSTRAINT kisi_vekaleti_islem CHECK (islem = 'satin-alma.onayla'),
  baslangic date NOT NULL,
  bitis date NOT NULL,
  aciklama text NOT NULL DEFAULT '' CONSTRAINT kisi_vekaleti_aciklama CHECK (length(aciklama) <= 500),
  tanimlayan_kisi_id int NOT NULL CONSTRAINT kisi_vekaleti_tanimlayan_fk REFERENCES kisi,
  olusturma timestamptz NOT NULL DEFAULT now(),
  iptal_zamani timestamptz,
  iptal_eden_kisi_id int CONSTRAINT kisi_vekaleti_iptal_eden_fk REFERENCES kisi,
  iptal_notu text NOT NULL DEFAULT '' CONSTRAINT kisi_vekaleti_iptal_notu CHECK (length(iptal_notu) <= 500),
  surum int NOT NULL DEFAULT 1,
  CONSTRAINT kisi_vekaleti_kendine CHECK (veren_kisi_id <> vekil_kisi_id),
  CONSTRAINT kisi_vekaleti_aralik CHECK (bitis >= baslangic),
  CONSTRAINT kisi_vekaleti_iptal_butun CHECK ((iptal_zamani IS NULL) = (iptal_eden_kisi_id IS NULL))
);
-- Her istekte vekilin etkin vekaleti aranır; iptal edilmemiş satırlar.
CREATE INDEX kisi_vekaleti_vekil_idx ON kisi_vekaleti (vekil_kisi_id, bitis) WHERE iptal_zamani IS NULL;
CREATE INDEX kisi_vekaleti_veren_idx ON kisi_vekaleti (veren_kisi_id, bitis);
CREATE INDEX kisi_vekaleti_tanimlayan_fk_idx ON kisi_vekaleti (tanimlayan_kisi_id);
CREATE INDEX kisi_vekaleti_iptal_eden_fk_idx ON kisi_vekaleti (iptal_eden_kisi_id);

-- Silinmez; güncelleme yalnız iptal içindir: iptal edilmemiş satıra iptal alanları ve sürüm yazılır, öteki alan değişmez.
CREATE OR REPLACE FUNCTION kisi_vekaleti_yalniz_iptal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Vekalet silinmez, iptal edilir' USING ERRCODE = 'check_violation', CONSTRAINT = 'kisi_vekaleti_yalniz_iptal';
  END IF;
  IF OLD.iptal_zamani IS NOT NULL
     OR NEW.iptal_zamani IS NULL
     OR (NEW.veren_kisi_id, NEW.vekil_kisi_id, NEW.islem, NEW.baslangic, NEW.bitis, NEW.aciklama, NEW.tanimlayan_kisi_id, NEW.olusturma)
        IS DISTINCT FROM (OLD.veren_kisi_id, OLD.vekil_kisi_id, OLD.islem, OLD.baslangic, OLD.bitis, OLD.aciklama, OLD.tanimlayan_kisi_id, OLD.olusturma) THEN
    RAISE EXCEPTION 'Vekalette yalnız iptal yazılır' USING ERRCODE = 'check_violation', CONSTRAINT = 'kisi_vekaleti_yalniz_iptal';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kisi_vekaleti_yalniz_iptal BEFORE UPDATE OR DELETE ON kisi_vekaleti
  FOR EACH ROW EXECUTE FUNCTION kisi_vekaleti_yalniz_iptal();
