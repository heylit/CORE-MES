-- Kontrol planının proses karakteristiği satırları (3970 a): balonu olmayan, PFMEA zincirinin nedeninden gelen proses parametresi
-- (takım ömrü, fırın sıcaklığı gibi). Satır resmin (revizyonun) kontrol tablosuyla bütün yazılır; sürümü kontrol_tablosu_surum'dur.
-- PFMEA zinciri proses modülündedir; bağ parça içindeki kararlı zincir numarasıyladır ve yabancı anahtar değildir (zincir silinince
-- satır kalır, ekran "PFMEA'da yok" der). Yalnız yeni boş tablo; var olan hiçbir satır değişmez.

CREATE TABLE kalite_merkezi_proses_karakteristigi (
  resim_id int NOT NULL REFERENCES kalite_merkezi_resim (id),
  sira int NOT NULL CONSTRAINT kalite_merkezi_proses_karakteristigi_sira CHECK (sira BETWEEN 1 AND 500),
  op_no int NOT NULL CONSTRAINT kalite_merkezi_proses_karakteristigi_op_no CHECK (op_no > 0),
  karakteristik text NOT NULL CONSTRAINT kalite_merkezi_proses_karakteristigi_karakteristik CHECK (length(btrim(karakteristik)) BETWEEN 1 AND 120),
  spesifikasyon text CONSTRAINT kalite_merkezi_proses_karakteristigi_spesifikasyon CHECK (spesifikasyon IS NULL OR length(btrim(spesifikasyon)) BETWEEN 1 AND 120),
  olcum text CONSTRAINT kalite_merkezi_proses_karakteristigi_olcum CHECK (olcum IS NULL OR length(btrim(olcum)) BETWEEN 1 AND 120),
  numune text CONSTRAINT kalite_merkezi_proses_karakteristigi_numune CHECK (numune IS NULL OR length(btrim(numune)) BETWEEN 1 AND 60),
  siklik text CONSTRAINT kalite_merkezi_proses_karakteristigi_siklik CHECK (siklik IS NULL OR length(btrim(siklik)) BETWEEN 1 AND 60),
  tepki text CONSTRAINT kalite_merkezi_proses_karakteristigi_tepki CHECK (tepki IS NULL OR length(btrim(tepki)) BETWEEN 1 AND 300),
  zincir_no int CONSTRAINT kalite_merkezi_proses_karakteristigi_zincir_no CHECK (zincir_no IS NULL OR zincir_no > 0),
  guncelleyen_id int NOT NULL REFERENCES kisi,
  guncellendi timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (resim_id, sira)
);
CREATE INDEX kalite_merkezi_proses_karakteristigi_guncelleyen_idx ON kalite_merkezi_proses_karakteristigi (guncelleyen_id);
