-- PFMEA (3848-2, APQP alt aracı; 3848 a "Sahibinde araç", yetki 3848-2 a): parçanın proses hata türü ve etkileri analizi Proses
-- modülündedir; parça başına tek kayıt, satırlar rotanın operasyonuna bağlıdır. PFMEA zorunlu değildir (3277-3 a): kayıt yalnız biri
-- başlatınca açılır. Eylem önceliği (AP) ayar tablosundan hesaplanır; tablo boş başlar, yönetici doldurur (kaynak tablosu sistemde yok).
-- Yalnız ekler: yeni boş tablolar ve rol satırları; var olan hiçbir satır değişmez.

CREATE TABLE proses_pfmea (
  malzeme_id int PRIMARY KEY REFERENCES malzeme_katalog_karti (no),
  surum int NOT NULL DEFAULT 1 CONSTRAINT proses_pfmea_surum CHECK (surum > 0),
  olusturan_kisi_id int NOT NULL REFERENCES kisi,
  olusturma timestamptz NOT NULL DEFAULT now(),
  guncelleyen_kisi_id int NOT NULL REFERENCES kisi,
  guncelleme timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX proses_pfmea_olusturan_idx ON proses_pfmea (olusturan_kisi_id);
CREATE INDEX proses_pfmea_guncelleyen_idx ON proses_pfmea (guncelleyen_kisi_id);

-- Hata zinciri: operasyon -> işlev -> hata türü -> etki (S) -> neden (O) -> önleme ve tespit (D) -> aksiyon. Liste kayıtla birlikte
-- bütün yazılır; kaydın sürümü artar. Operasyon ürünün bir kez verilmiş OP numarasıdır (NC kaydıyla aynı kural).
CREATE TABLE proses_pfmea_satiri (
  malzeme_id int NOT NULL REFERENCES proses_pfmea,
  sira int NOT NULL CONSTRAINT proses_pfmea_satiri_sira CHECK (sira > 0),
  op_no int,
  islev text CONSTRAINT proses_pfmea_satiri_islev CHECK (islev IS NULL OR (btrim(islev) <> '' AND char_length(islev) <= 200)),
  hata_turu text NOT NULL CONSTRAINT proses_pfmea_satiri_hata_turu CHECK (btrim(hata_turu) <> '' AND char_length(hata_turu) <= 200),
  etki text CONSTRAINT proses_pfmea_satiri_etki CHECK (etki IS NULL OR (btrim(etki) <> '' AND char_length(etki) <= 200)),
  siddet smallint CONSTRAINT proses_pfmea_satiri_siddet CHECK (siddet BETWEEN 1 AND 10),
  neden text CONSTRAINT proses_pfmea_satiri_neden CHECK (neden IS NULL OR (btrim(neden) <> '' AND char_length(neden) <= 200)),
  olasilik smallint CONSTRAINT proses_pfmea_satiri_olasilik CHECK (olasilik BETWEEN 1 AND 10),
  onleme text CONSTRAINT proses_pfmea_satiri_onleme CHECK (onleme IS NULL OR (btrim(onleme) <> '' AND char_length(onleme) <= 200)),
  tespit text CONSTRAINT proses_pfmea_satiri_tespit CHECK (tespit IS NULL OR (btrim(tespit) <> '' AND char_length(tespit) <= 200)),
  tespit_puani smallint CONSTRAINT proses_pfmea_satiri_tespit_puani CHECK (tespit_puani BETWEEN 1 AND 10),
  -- Kalite Merkezi'ndeki balon numarası (karakteristik); bağ numarayladır, balon revizyonda kopyalanınca numara aynı kalır.
  balon_no int CONSTRAINT proses_pfmea_satiri_balon_no CHECK (balon_no > 0),
  aksiyon text CONSTRAINT proses_pfmea_satiri_aksiyon CHECK (aksiyon IS NULL OR (btrim(aksiyon) <> '' AND char_length(aksiyon) <= 300)),
  -- Sorumlu bu dilimde metindir: PFMEA yazan rollerin kişi listesi okuma yetkisi yok; aksiyon göreve bağlanınca (sonraki dilim) kişi olur.
  aksiyon_sorumlu text CONSTRAINT proses_pfmea_satiri_aksiyon_sorumlu CHECK (aksiyon_sorumlu IS NULL OR (btrim(aksiyon_sorumlu) <> '' AND char_length(aksiyon_sorumlu) <= 80)),
  aksiyon_son_gun date,
  aksiyon_kapandi boolean NOT NULL DEFAULT false,
  PRIMARY KEY (malzeme_id, sira),
  CONSTRAINT proses_pfmea_satiri_operasyon FOREIGN KEY (malzeme_id, op_no) REFERENCES rota_op_numarasi,
  -- Sorumlu ve son gün aksiyonsuz tutulmaz.
  CONSTRAINT proses_pfmea_satiri_aksiyon_alanlari CHECK (aksiyon IS NOT NULL OR (aksiyon_sorumlu IS NULL AND aksiyon_son_gun IS NULL AND NOT aksiyon_kapandi))
);

-- AP ayar tablosu: sırayla denenir, S, O ve D aralığına uyan ilk kural önceliği verir; uyan yoksa öncelik hesaplanmaz.
CREATE TABLE proses_pfmea_ap_kurali (
  sira int PRIMARY KEY CONSTRAINT proses_pfmea_ap_kurali_sira CHECK (sira > 0),
  siddet_alt smallint NOT NULL, siddet_ust smallint NOT NULL,
  olasilik_alt smallint NOT NULL, olasilik_ust smallint NOT NULL,
  tespit_alt smallint NOT NULL, tespit_ust smallint NOT NULL,
  oncelik text NOT NULL CONSTRAINT proses_pfmea_ap_kurali_oncelik CHECK (oncelik IN ('yuksek', 'orta', 'dusuk')),
  guncelleyen_kisi_id int NOT NULL REFERENCES kisi,
  guncelleme timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT proses_pfmea_ap_kurali_araliklar CHECK (
    siddet_alt BETWEEN 1 AND 10 AND siddet_ust BETWEEN siddet_alt AND 10
    AND olasilik_alt BETWEEN 1 AND 10 AND olasilik_ust BETWEEN olasilik_alt AND 10
    AND tespit_alt BETWEEN 1 AND 10 AND tespit_ust BETWEEN tespit_alt AND 10)
);
CREATE INDEX proses_pfmea_ap_kurali_guncelleyen_idx ON proses_pfmea_ap_kurali (guncelleyen_kisi_id);

-- 3848-2 a: PFMEA'yı proses mühendisi, kalite ve üretim müdürü yazar; yönetici bayraklı rol olarak zaten alır. AP tablosu
-- (proses.pfmea-ap-ayar) yalnız yöneticidedir, hiçbir role satır eklenmez. Bilinmeyen rol kodu NOT NULL'a takılır.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = k), 'proses.pfmea-yaz' FROM unnest(ARRAY['proses_muhendisi', 'kalite', 'uretim_muduru']) AS k
ON CONFLICT (rol_id, islem) DO NOTHING;
