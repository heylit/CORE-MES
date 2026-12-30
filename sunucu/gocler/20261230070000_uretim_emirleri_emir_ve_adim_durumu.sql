-- Son durum notu her adıma, elle yazılan durum emrin kendisine de girer (5656). İki yeni ve boş tablo; var olan satır değişmez.
-- Notta her satır yazıldığı andaki son satırı (onceki_id) taşır: aynı önceki üstüne ikinci yazım tekillikten döner.
CREATE TABLE uretim_emirleri_adim_son_durum (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  is_emri_id int NOT NULL REFERENCES uretim_emirleri_is_emri ON DELETE CASCADE,
  onceki_id int REFERENCES uretim_emirleri_adim_son_durum ON DELETE CASCADE,
  metin text CONSTRAINT uretim_emirleri_adim_son_durum_metin CHECK (metin IS NULL OR (btrim(metin) <> '' AND char_length(metin) <= 300)),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uretim_emirleri_adim_son_durum_sira UNIQUE NULLS NOT DISTINCT (is_emri_id, onceki_id)
);
CREATE INDEX uretim_emirleri_adim_son_durum_is_emri ON uretim_emirleri_adim_son_durum (is_emri_id, id DESC);
CREATE INDEX uretim_emirleri_adim_son_durum_kisi_fk_idx ON uretim_emirleri_adim_son_durum (kisi_id);
CREATE INDEX uretim_emirleri_adim_son_durum_onceki_fk_idx ON uretim_emirleri_adim_son_durum (onceki_id);

CREATE TRIGGER uretim_emirleri_adim_son_durum_degismez BEFORE UPDATE ON uretim_emirleri_adim_son_durum
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_adim_son_durum_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_adim_son_durum
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Geçerli elle durum emrin son satırı 'yaz' ise vardır. 'dustu' satırını kişi değil, emrin durumu değişince aşağıdaki tetikleyici yazar.
CREATE TABLE uretim_emirleri_emir_statusu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  emir_id int NOT NULL REFERENCES uretim_emri ON DELETE CASCADE,
  onceki_id int REFERENCES uretim_emirleri_emir_statusu ON DELETE CASCADE,
  olay text NOT NULL CONSTRAINT uretim_emirleri_emir_statusu_olay CHECK (olay IN ('yaz', 'kaldir', 'dustu')),
  statu text CONSTRAINT uretim_emirleri_emir_statusu_statu CHECK (statu IS NULL OR (char_length(statu) BETWEEN 1 AND 40)),
  aciklama text CONSTRAINT uretim_emirleri_emir_statusu_aciklama CHECK (aciklama IS NULL OR (btrim(aciklama) <> '' AND char_length(aciklama) <= 500)),
  kisi_id int REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uretim_emirleri_emir_statusu_dolu CHECK ((olay = 'yaz') = (statu IS NOT NULL) AND (olay = 'yaz' OR aciklama IS NULL)),
  CONSTRAINT uretim_emirleri_emir_statusu_kisi CHECK ((olay = 'dustu') = (kisi_id IS NULL)),
  CONSTRAINT uretim_emirleri_emir_statusu_sira UNIQUE NULLS NOT DISTINCT (emir_id, onceki_id)
);
CREATE INDEX uretim_emirleri_emir_statusu_emir ON uretim_emirleri_emir_statusu (emir_id, id DESC);
CREATE INDEX uretim_emirleri_emir_statusu_kisi_fk_idx ON uretim_emirleri_emir_statusu (kisi_id) WHERE kisi_id IS NOT NULL;
CREATE INDEX uretim_emirleri_emir_statusu_onceki_fk_idx ON uretim_emirleri_emir_statusu (onceki_id);

CREATE TRIGGER uretim_emirleri_emir_statusu_degismez BEFORE UPDATE ON uretim_emirleri_emir_statusu
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_emir_statusu_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_emir_statusu
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Emrin durumu her operasyon arasında yeniden "planlı" olur; yazıldığı andaki durumla karşılaştırmak düşmüş yazıyı geri getirirdi. Durumu
-- yazan yol çoktur, düşme bu yüzden tek yerde ve kalıcıdır. Partilere dağıtılan emrin durumu artık partilerinden okunur.
CREATE FUNCTION uretim_emirleri_emir_statusu_dusur() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO uretim_emirleri_emir_statusu (emir_id, onceki_id, olay)
  SELECT s.emir_id, s.id, 'dustu'
    FROM (SELECT id, emir_id, olay FROM uretim_emirleri_emir_statusu WHERE emir_id = NEW.id ORDER BY id DESC LIMIT 1) s
   WHERE s.olay = 'yaz';
  RETURN NULL;
END
$$;
CREATE TRIGGER uretim_emirleri_emir_statusu_durum_degisti AFTER UPDATE OF durum, ust_kayit ON uretim_emri
  FOR EACH ROW WHEN (NEW.durum <> OLD.durum OR (NEW.ust_kayit AND NOT OLD.ust_kayit))
  EXECUTE FUNCTION uretim_emirleri_emir_statusu_dusur();
