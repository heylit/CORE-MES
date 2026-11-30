-- Ön rota (3958; kararlar 1 c, 2 a, 3 a, 4 a): parçanın nasıl yapılacağının rota tablolarına yazılmayan taslağı. Operasyon satırında
-- bir kez girilen detay (sınıf, istasyon, makineler, aparat, takım, ölçüm aleti, süreler) parça satırında sayılır; aynı bilgi iki yerde
-- elle yazılmaz. Kartı olmayan parça tanımla girilir; RFQ bağı ayrı dilimde gelir. Ağaç (3958-5 b): her düğüm bir ön rotadır (üst parça,
-- balon/sıra no, üst başına miktar); seviye ağaçtan hesaplanır. Aktarımdan önce ağacın tek kaynağı ön rotadır, sonra rotanın girdileri. "Bilinmiyor" ayrı değerdir, boş "girilmedi" demektir.
-- Yalnız ekler: yeni boş tablolar; var olan hiçbir satır değişmez.
CREATE TABLE proses_on_rota (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tanim text NOT NULL CONSTRAINT proses_on_rota_tanim CHECK (btrim(tanim) = tanim AND char_length(tanim) BETWEEN 1 AND 200),
  malzeme_no int REFERENCES malzeme_katalog_karti (no),
  ham_malzeme text CONSTRAINT proses_on_rota_ham_malzeme CHECK (btrim(ham_malzeme) = ham_malzeme AND char_length(ham_malzeme) BETWEEN 1 AND 120),
  ham_olcu text CONSTRAINT proses_on_rota_ham_olcu CHECK (btrim(ham_olcu) = ham_olcu AND char_length(ham_olcu) BETWEEN 1 AND 120),
  sartname_notu text CONSTRAINT proses_on_rota_sartname_notu CHECK (btrim(sartname_notu) = sartname_notu AND char_length(sartname_notu) BETWEEN 1 AND 500),
  ust_id int CONSTRAINT proses_on_rota_ust REFERENCES proses_on_rota (id),
  balon_no int CONSTRAINT proses_on_rota_balon_no CHECK (balon_no BETWEEN 1 AND 9999),
  miktar numeric(14, 3) CONSTRAINT proses_on_rota_miktar CHECK (miktar > 0),
  -- Üretim (iç), alım (hazır parça, operasyonsuz) ya da fason (dışarıda yapılan parça).
  temin_tipi text NOT NULL DEFAULT 'uretim' CONSTRAINT proses_on_rota_temin_tipi CHECK (temin_tipi IN ('uretim', 'alim', 'fason')),
  sertifikalar text[] NOT NULL DEFAULT '{}' CONSTRAINT proses_on_rota_sertifikalar
    CHECK (sertifikalar <@ ARRAY['en10204-3.1', 'en10204-3.2', 'fai', 'ppap', 'rohs-reach']::text[]),
  notlar text CONSTRAINT proses_on_rota_notlar CHECK (btrim(notlar) = notlar AND char_length(notlar) BETWEEN 1 AND 1000),
  durum text NOT NULL DEFAULT 'taslak' CONSTRAINT proses_on_rota_durum CHECK (durum IN ('taslak', 'onayli', 'aktarildi')),
  onaylayan_kisi_id int REFERENCES kisi,
  onay timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT proses_on_rota_surum CHECK (surum > 0),
  olusturan_kisi_id int NOT NULL REFERENCES kisi,
  olusturma timestamptz NOT NULL DEFAULT now(),
  guncelleyen_kisi_id int NOT NULL REFERENCES kisi,
  guncelleme timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT proses_on_rota_onay CHECK (
    (durum = 'taslak' AND onaylayan_kisi_id IS NULL AND onay IS NULL)
    OR (durum <> 'taslak' AND onaylayan_kisi_id IS NOT NULL AND onay IS NOT NULL)),
  -- Kök düğümün miktarı ve balonu yoktur; alt düğüm üst başına miktar taşır.
  CONSTRAINT proses_on_rota_agac CHECK ((ust_id IS NULL AND miktar IS NULL AND balon_no IS NULL) OR (ust_id IS NOT NULL AND miktar IS NOT NULL)),
  CONSTRAINT proses_on_rota_kendine_bagli CHECK (ust_id IS NULL OR ust_id <> id)
);
CREATE INDEX proses_on_rota_ust_idx ON proses_on_rota (ust_id);

CREATE TABLE proses_on_rota_operasyonu (
  on_rota_id int NOT NULL REFERENCES proses_on_rota ON DELETE CASCADE,
  op_no int NOT NULL CONSTRAINT proses_on_rota_operasyonu_op_no CHECK (op_no BETWEEN 1 AND 9999),
  sinif text NOT NULL CONSTRAINT proses_on_rota_operasyonu_sinif
    CHECK (sinif IN ('torna', 'freze', 'bes-eksen', 'taslama', 'capak', 'olcum', 'dis', 'diger')),
  operasyon_tipi_id int REFERENCES istasyonlar_operasyon_tipi,
  tanim text CONSTRAINT proses_on_rota_operasyonu_tanim CHECK (btrim(tanim) = tanim AND char_length(tanim) BETWEEN 1 AND 120),
  -- Dış operasyonun işlemi (ısıl işlem, kaplama gibi); iç operasyonda yoktur, dış operasyonun istasyonu yoktur.
  dis_islem text CONSTRAINT proses_on_rota_operasyonu_dis_islem CHECK (btrim(dis_islem) = dis_islem AND char_length(dis_islem) BETWEEN 1 AND 120),
  -- Dış işlemin türü (3958-5 a): ısıl işlem ve yüzey/kaplama parça satırında ayrı listelenir.
  dis_tur text CONSTRAINT proses_on_rota_operasyonu_dis_tur CHECK (dis_tur IN ('isil-islem', 'yuzey-kaplama', 'diger')),
  standart text CONSTRAINT proses_on_rota_operasyonu_standart CHECK (btrim(standart) = standart AND char_length(standart) BETWEEN 1 AND 120),
  istasyon_id int REFERENCES istasyon,
  aparat text CONSTRAINT proses_on_rota_operasyonu_aparat CHECK (aparat IN ('mevcut', 'yeni', 'gerekmez', 'bilinmiyor')),
  takim text CONSTRAINT proses_on_rota_operasyonu_takim CHECK (takim IN ('mevcut', 'yeni', 'bilinmiyor')),
  takim_notu text CONSTRAINT proses_on_rota_operasyonu_takim_notu CHECK (btrim(takim_notu) = takim_notu AND char_length(takim_notu) BETWEEN 1 AND 200),
  olcum_aleti text CONSTRAINT proses_on_rota_operasyonu_olcum_aleti CHECK (olcum_aleti IN ('gerekli', 'gerekmez', 'bilinmiyor')),
  ayar_dk numeric(10, 2) CONSTRAINT proses_on_rota_operasyonu_ayar_dk CHECK (ayar_dk >= 0),
  birim_dk numeric(10, 2) CONSTRAINT proses_on_rota_operasyonu_birim_dk CHECK (birim_dk > 0),
  PRIMARY KEY (on_rota_id, op_no),
  CONSTRAINT proses_on_rota_operasyonu_dis_alanlari CHECK (
    (sinif = 'dis' AND istasyon_id IS NULL) OR (sinif <> 'dis' AND dis_islem IS NULL AND dis_tur IS NULL))
);

-- Operasyonun yapılabileceği makineler (alternatifler); katalogdan seçilir, ön rota makine tanımlamaz.
CREATE TABLE proses_on_rota_makinesi (
  on_rota_id int NOT NULL,
  op_no int NOT NULL,
  makine_id int NOT NULL REFERENCES makine,
  PRIMARY KEY (on_rota_id, op_no, makine_id),
  CONSTRAINT proses_on_rota_makinesi_operasyon FOREIGN KEY (on_rota_id, op_no) REFERENCES proses_on_rota_operasyonu ON DELETE CASCADE
);
CREATE INDEX proses_on_rota_makinesi_makine_idx ON proses_on_rota_makinesi (makine_id);
