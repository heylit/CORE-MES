-- 4770 D4: SmartES'in saydığı adımda CORE'dan yazılan adet farkı (telafi) ve SmartES sonradan saydığında kapanan payı. Telafi kapanmasa
-- SmartES'in sonraki sayımı aynı parçayı ikinci kez yazardı.
CREATE TABLE smartes_telafi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  is_emri_id int NOT NULL REFERENCES uretim_emirleri_is_emri (id),
  tur text NOT NULL CONSTRAINT smartes_telafi_tur CHECK (tur IN ('saglam', 'hurda')),
  -- Eksi telafi: CORE, SmartES'ten azdır.
  adet int NOT NULL CONSTRAINT smartes_telafi_adet CHECK (adet <> 0),
  -- gelecek: SmartES'e sonra girilecek; kalici: girilmeyecek.
  kip text NOT NULL CONSTRAINT smartes_telafi_kip CHECK (kip IN ('gelecek', 'kalici')),
  -- Kapanış satırlarının toplamı; açık kalan adet eksi kapanandır.
  kapanan int NOT NULL DEFAULT 0,
  neden text NOT NULL CONSTRAINT smartes_telafi_neden CHECK (btrim(neden) <> '' AND length(neden) <= 500),
  yazan_kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  -- Girilmeyecek denen telafiden sonra SmartES'in yazılan ilk sayımı: aynı parça olabilir, bir kez işaretlenir.
  isaret_onay_id bigint REFERENCES smartes_adet_onayi (id),
  CONSTRAINT smartes_telafi_kapanan CHECK (kapanan = 0 OR (sign(kapanan) = sign(adet) AND abs(kapanan) <= abs(adet))),
  CONSTRAINT smartes_telafi_isaret CHECK (isaret_onay_id IS NULL OR kip = 'kalici')
);
CREATE INDEX smartes_telafi_acik_idx ON smartes_telafi (is_emri_id, id) WHERE kapanan <> adet;

CREATE TABLE smartes_telafi_kapanisi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  telafi_id int NOT NULL REFERENCES smartes_telafi (id),
  -- Telafiyi kapatan SmartES sayımı; boşsa kişi toplamı ters yönde değiştirmiştir.
  onay_id bigint REFERENCES smartes_adet_onayi (id),
  adet int NOT NULL CONSTRAINT smartes_telafi_kapanisi_adet CHECK (adet <> 0),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT smartes_telafi_kapanisi_tek UNIQUE (telafi_id, onay_id)
);
CREATE INDEX smartes_telafi_kapanisi_onay_idx ON smartes_telafi_kapanisi (onay_id) WHERE onay_id IS NOT NULL;
CREATE TRIGGER smartes_telafi_kapanisi_degismez BEFORE UPDATE OR DELETE ON smartes_telafi_kapanisi FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER smartes_telafi_kapanisi_bosaltilmaz BEFORE TRUNCATE ON smartes_telafi_kapanisi FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
