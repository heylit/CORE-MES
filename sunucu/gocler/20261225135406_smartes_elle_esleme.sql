-- 5099: iş emri SmartES'te var olan kayda elle eşlenir ve bağı koparılır. Yalnız ekler: var olan satırların değeri değişmez.
ALTER TABLE smartes_giden
  -- Dolu ise kayıt SmartES'te başkasınca açılmış ve elle eşlenmiştir: numarası SmartES'inkidir, yalnız adedi güncellenir.
  ADD COLUMN smartes_id bigint CONSTRAINT smartes_giden_smartes_id CHECK (smartes_id > 0),
  -- Aynı numara SmartES'te operasyonlar arasında yinelenebilir; elle eşlenen kaydın sayımı numara ve operasyonla bulunur.
  ADD COLUMN operasyon text CONSTRAINT smartes_giden_operasyon CHECK (length(operasyon) <= 200),
  -- Bundan önce üretilmiş adet kendiliğinden yazılmaz.
  ADD COLUMN bag_zamani timestamptz,
  ADD COLUMN smartes_tarihi timestamptz;
ALTER TABLE smartes_giden ADD CONSTRAINT smartes_giden_elle_butun CHECK ((smartes_id IS NULL) = (bag_zamani IS NULL));
CREATE UNIQUE INDEX smartes_giden_smartes_id_tek ON smartes_giden (smartes_id) WHERE smartes_id IS NOT NULL;
CREATE INDEX smartes_giden_no_sira ON smartes_giden (smartes_is_emri_no, is_emri_id);

-- Bağın kalıcı izi: koparılan bağın giden satırı kalkar, hangi SmartES kaydı olduğu burada kalır. is_emri_id smartes_giden gibi bağsızdır.
CREATE TABLE smartes_bag_olayi (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  is_emri_id int NOT NULL CONSTRAINT smartes_bag_olayi_is_emri CHECK (is_emri_id > 0),
  tur text NOT NULL CONSTRAINT smartes_bag_olayi_tur CHECK (tur IN ('eslendi', 'koparildi', 'pasif', 'silindi')),
  smartes_is_emri_no text NOT NULL CONSTRAINT smartes_bag_olayi_no CHECK (btrim(smartes_is_emri_no) <> '' AND length(smartes_is_emri_no) <= 200),
  -- CORE'un gönderdiği kaydın SmartES kimliği bilinmeyebilir.
  smartes_id bigint CONSTRAINT smartes_bag_olayi_smartes_id CHECK (smartes_id > 0),
  operasyon text CONSTRAINT smartes_bag_olayi_operasyon CHECK (length(operasyon) <= 200),
  gerekce text CONSTRAINT smartes_bag_olayi_gerekce CHECK (gerekce IS NULL OR (btrim(gerekce) <> '' AND length(gerekce) <= 500)),
  kisi_id int NOT NULL CONSTRAINT smartes_bag_olayi_kisi REFERENCES kisi (id),
  zaman timestamptz NOT NULL,
  CONSTRAINT smartes_bag_olayi_gerekceli CHECK (tur NOT IN ('koparildi', 'silindi') OR gerekce IS NOT NULL)
);
CREATE INDEX smartes_bag_olayi_adim_sira ON smartes_bag_olayi (is_emri_id, id);
CREATE INDEX smartes_bag_olayi_no_sira ON smartes_bag_olayi (smartes_is_emri_no, id);
CREATE OR REPLACE TRIGGER smartes_bag_olayi_yalniz_ekleme BEFORE UPDATE OR DELETE ON smartes_bag_olayi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();

-- bag-oncesi: adet, kayıt CORE'a eşlenmeden önce üretilmiştir; kişi "Al" deyince yazılır.
ALTER TABLE smartes_adet_onayi DROP CONSTRAINT smartes_adet_onayi_bekleme;
ALTER TABLE smartes_adet_onayi ADD CONSTRAINT smartes_adet_onayi_bekleme
  CHECK (bekleme IS NULL OR bekleme IN ('kisi-eslenmedi', 'fire-eslenmedi', 'eksi-fark', 'terminal-isi', 'bag-oncesi'));
-- bag-koptu: yazılmamış sayım ve hareket, SmartES bağı koparılınca kapanmıştır.
ALTER TABLE smartes_adet_onayi DROP CONSTRAINT smartes_adet_onayi_kapanma;
ALTER TABLE smartes_adet_onayi ADD CONSTRAINT smartes_adet_onayi_kapanma CHECK (kapanma IN ('devralma', 'baska-kanal', 'bag-koptu'));
ALTER TABLE smartes_hareket DROP CONSTRAINT smartes_hareket_kapanma;
ALTER TABLE smartes_hareket ADD CONSTRAINT smartes_hareket_kapanma CHECK (kapanma IN ('devralma', 'baska-kanal', 'bag-koptu'));
