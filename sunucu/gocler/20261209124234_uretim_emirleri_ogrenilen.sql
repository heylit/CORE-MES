-- 4320 (kart "a", B): parçaya bağlı "öğrenilen" notları ve "uygulanmalı" notun yeni emirde geçildiği iz. İki yeni ve boş tablo; var olan
-- veri dönüşmez. Not metni sonradan değişmez (düzeltme yeni not + eskiyi kaldır); kaldırma yumuşaktır, satır kalır (Risk d3). Notun
-- yazıldığı andaki parça (çizim) revizyonu satırda durur; sonradan doldurulamaz (Risk d1). Not parçanındır: emir silinince (bekleyen emir,
-- deneme verisi temizleme) not kalır, yalnız emir bağı boşalır (Risk n1); o emirdeki onay izleri emirle gider.
CREATE TABLE uretim_emirleri_ders (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  malzeme_no int NOT NULL CONSTRAINT uretim_emirleri_ders_malzeme REFERENCES malzeme_katalog_karti (no),
  emir_id int CONSTRAINT uretim_emirleri_ders_emir REFERENCES uretim_emri ON DELETE SET NULL,
  op_no int CONSTRAINT uretim_emirleri_ders_op CHECK (op_no IS NULL OR op_no > 0),
  kategori text NOT NULL CONSTRAINT uretim_emirleri_ders_kategori CHECK (kategori IN (
    'sure', 'fikstur', 'takim', 'olcu', 'malzeme', 'fason', 'diger')),
  metin text NOT NULL CONSTRAINT uretim_emirleri_ders_metin CHECK (btrim(metin) <> '' AND char_length(metin) <= 500),
  etki text NOT NULL CONSTRAINT uretim_emirleri_ders_etki CHECK (etki IN ('bilgi', 'uygulanmali')),
  revizyon_id int CONSTRAINT uretim_emirleri_ders_revizyon REFERENCES belge_merkezi_revizyon (id),
  revizyon_kodu text CONSTRAINT uretim_emirleri_ders_revizyon_kodu CHECK (
    revizyon_kodu IS NULL OR (btrim(revizyon_kodu) <> '' AND char_length(revizyon_kodu) <= 20)),
  yazan_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  kaldiran_id int REFERENCES kisi,
  kaldirma_zamani timestamptz,
  CONSTRAINT uretim_emirleri_ders_revizyon_kaynakli CHECK (revizyon_kodu IS NULL OR revizyon_id IS NOT NULL),
  CONSTRAINT uretim_emirleri_ders_kaldirma_butun CHECK ((kaldiran_id IS NULL) = (kaldirma_zamani IS NULL))
);
CREATE INDEX uretim_emirleri_ders_malzeme_idx ON uretim_emirleri_ders (malzeme_no, id DESC);
CREATE INDEX uretim_emirleri_ders_emir_fk_idx ON uretim_emirleri_ders (emir_id);
CREATE INDEX uretim_emirleri_ders_revizyon_fk_idx ON uretim_emirleri_ders (revizyon_id);
CREATE INDEX uretim_emirleri_ders_yazan_fk_idx ON uretim_emirleri_ders (yazan_id);
CREATE INDEX uretim_emirleri_ders_kaldiran_fk_idx ON uretim_emirleri_ders (kaldiran_id);

-- Satır güncellenmez; iki istisna: kaldırılmamış satır bir kez kaldırılır (yalnız kaldıran ve kaldırma zamanı dolar) ve emir silinince
-- yabancı anahtar emir bağını boşaltır.
CREATE FUNCTION uretim_emirleri_ders_yalniz_kaldirma() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  kaldirma boolean := (OLD.kaldiran_id, OLD.kaldirma_zamani) IS DISTINCT FROM (NEW.kaldiran_id, NEW.kaldirma_zamani);
  emir boolean := OLD.emir_id IS DISTINCT FROM NEW.emir_id;
BEGIN
  IF (OLD.id, OLD.malzeme_no, OLD.op_no, OLD.kategori, OLD.metin, OLD.etki, OLD.revizyon_id, OLD.revizyon_kodu, OLD.yazan_id, OLD.zaman)
       IS DISTINCT FROM
     (NEW.id, NEW.malzeme_no, NEW.op_no, NEW.kategori, NEW.metin, NEW.etki, NEW.revizyon_id, NEW.revizyon_kodu, NEW.yazan_id, NEW.zaman)
     OR (emir AND NEW.emir_id IS NOT NULL)
     OR (kaldirma AND (OLD.kaldiran_id IS NOT NULL OR NEW.kaldiran_id IS NULL))
     OR NOT (kaldirma OR emir) THEN
    RAISE EXCEPTION 'uretim_emirleri_ders: not değişmez; yalnız kaldırılmamış not bir kez kaldırılır' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER uretim_emirleri_ders_degismez BEFORE UPDATE ON uretim_emirleri_ders
  FOR EACH ROW EXECUTE FUNCTION uretim_emirleri_ders_yalniz_kaldirma();
CREATE TRIGGER uretim_emirleri_ders_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_ders
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- "Uygulanmalı" notun yeni emir açılırken okunup geçildiği iz (Risk d2): kim, hangi emirde, ne zaman. Bir not bir emirde bir kez.
CREATE TABLE uretim_emirleri_ders_onay (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ders_id int NOT NULL CONSTRAINT uretim_emirleri_ders_onay_ders REFERENCES uretim_emirleri_ders ON DELETE CASCADE,
  emir_id int NOT NULL CONSTRAINT uretim_emirleri_ders_onay_emir REFERENCES uretim_emri ON DELETE CASCADE,
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uretim_emirleri_ders_onay_tek UNIQUE (ders_id, emir_id)
);
CREATE INDEX uretim_emirleri_ders_onay_emir_fk_idx ON uretim_emirleri_ders_onay (emir_id);
CREATE INDEX uretim_emirleri_ders_onay_kisi_fk_idx ON uretim_emirleri_ders_onay (kisi_id);

CREATE TRIGGER uretim_emirleri_ders_onay_degismez BEFORE UPDATE ON uretim_emirleri_ders_onay
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_ders_onay_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_ders_onay
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
