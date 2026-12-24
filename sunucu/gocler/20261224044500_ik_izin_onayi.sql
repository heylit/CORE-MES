-- İzin talebi sırayla üç onaydan geçer (4879); her onay kimin, neyi, ne zaman onayladığını saklayan değişmez satırdır. ik_izin değişmez: eski sürüm yazmayı sürdürebilir.
CREATE TABLE ik_izin_onayi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  izin_no int NOT NULL CONSTRAINT ik_izin_onayi_izin_fk REFERENCES ik_izin (no),
  basamak smallint NOT NULL CONSTRAINT ik_izin_onayi_basamak CHECK (basamak BETWEEN 1 AND 3),
  sonuc text NOT NULL CONSTRAINT ik_izin_onayi_sonuc CHECK (sonuc IN ('onay', 'gecildi', 'ret', 'dustu')),
  personel_no int NOT NULL CONSTRAINT ik_izin_onayi_personel_fk REFERENCES ik_personel (no),
  tur text NOT NULL,
  baslangic date NOT NULL,
  bitis date NOT NULL,
  gun numeric(14,4),
  kisi_id int NOT NULL CONSTRAINT ik_izin_onayi_kisi_fk REFERENCES kisi (id),
  vekalet_id int CONSTRAINT ik_izin_onayi_vekalet_fk REFERENCES kisi_vekaleti,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ik_izin_onayi_vekalet_karar CHECK (vekalet_id IS NULL OR sonuc IN ('onay', 'ret'))
);
CREATE INDEX ik_izin_onayi_izin ON ik_izin_onayi (izin_no, id);
CREATE TRIGGER ik_izin_onayi_yalniz_ekleme BEFORE UPDATE OR DELETE ON ik_izin_onayi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER ik_izin_onayi_bosaltma_yok BEFORE TRUNCATE ON ik_izin_onayi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
