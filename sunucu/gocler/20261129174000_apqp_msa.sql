-- MSA / GRR çalışması (3848-4, APQP alt aracı): bir resmin (revizyonun) bir balonu için parça x operatör x tekrar ölçümü.
-- Sonuç (EV, AV, GRR, PV, ndc) okumada hesaplanır, tutulmaz. Balon numarayla bağlıdır (plan değişince numara kalır; kaldırılan balonun
-- çalışması yerinde durur). Yalnız yeni tablo; var olan satır değişmez.

CREATE TABLE kalite_merkezi_msa_calismasi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  resim_id int NOT NULL CONSTRAINT kalite_merkezi_msa_calismasi_resim REFERENCES kalite_merkezi_resim (id),
  balon_no int NOT NULL CONSTRAINT kalite_merkezi_msa_calismasi_balon_no CHECK (balon_no >= 1),
  alet text CONSTRAINT kalite_merkezi_msa_calismasi_alet CHECK (alet IS NULL OR (btrim(alet) <> '' AND length(alet) <= 200)),
  parca_sayisi int NOT NULL CONSTRAINT kalite_merkezi_msa_calismasi_parca CHECK (parca_sayisi BETWEEN 2 AND 10),
  tekrar_sayisi int NOT NULL CONSTRAINT kalite_merkezi_msa_calismasi_tekrar CHECK (tekrar_sayisi BETWEEN 2 AND 3),
  operatorler jsonb NOT NULL CONSTRAINT kalite_merkezi_msa_calismasi_operatorler
    CHECK (jsonb_typeof(operatorler) = 'array' AND jsonb_array_length(operatorler) BETWEEN 2 AND 3),
  olcumler jsonb NOT NULL CONSTRAINT kalite_merkezi_msa_calismasi_olcumler
    CHECK (jsonb_typeof(olcumler) = 'array' AND jsonb_array_length(olcumler) = jsonb_array_length(operatorler)),
  aktif boolean NOT NULL DEFAULT true,
  surum int NOT NULL DEFAULT 1 CONSTRAINT kalite_merkezi_msa_calismasi_surum CHECK (surum >= 1),
  ekleyen_id int NOT NULL REFERENCES kisi,
  eklendi timestamptz NOT NULL DEFAULT now(),
  guncelleyen_id int NOT NULL REFERENCES kisi,
  guncellendi timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kalite_merkezi_msa_calismasi_resim_idx ON kalite_merkezi_msa_calismasi (resim_id, aktif, id);
CREATE INDEX kalite_merkezi_msa_calismasi_ekleyen_idx ON kalite_merkezi_msa_calismasi (ekleyen_id);
CREATE INDEX kalite_merkezi_msa_calismasi_guncelleyen_idx ON kalite_merkezi_msa_calismasi (guncelleyen_id);
