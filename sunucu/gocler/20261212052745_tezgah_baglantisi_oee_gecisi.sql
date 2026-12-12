-- 4400 (kart a): makine basina "OEE'yi tezgahtan al" gecisi aralik olarak tutulur; kapatma araligi bitirir, silmez, gecmis OEE degismez.
CREATE TABLE tezgah_oee_gecisi (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  makine_id integer NOT NULL REFERENCES makine (id),
  baslangic timestamptz NOT NULL,
  bitis timestamptz,
  acan_kisi_id integer NOT NULL REFERENCES kisi (id),
  kapatan_kisi_id integer REFERENCES kisi (id),
  CONSTRAINT tezgah_oee_gecisi_sira CHECK (bitis IS NULL OR bitis >= baslangic),
  CONSTRAINT tezgah_oee_gecisi_kapanis CHECK ((bitis IS NULL) = (kapatan_kisi_id IS NULL))
);

CREATE UNIQUE INDEX tezgah_oee_gecisi_acik ON tezgah_oee_gecisi (makine_id) WHERE bitis IS NULL;
CREATE INDEX tezgah_oee_gecisi_makine ON tezgah_oee_gecisi (makine_id, baslangic);
