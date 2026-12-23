-- 4760 D3b: ikinci kişi onayı açıkken devreye alma önce istek olur. İstek hiçbir sayım ve stok yazmaz; hazırlayanın seçimini, cevaplarını
-- ve yazılacak satırların özetini taşır. Onaylanınca yazılan devreye almaya bağlanır.
CREATE TABLE smartes_devreye_alma_istegi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uretim_emri_id int NOT NULL REFERENCES uretim_emri (id),
  hazirlayan_kisi_id int NOT NULL REFERENCES kisi (id),
  gerekce text NOT NULL CONSTRAINT smartes_devreye_alma_istegi_gerekce CHECK (btrim(gerekce) <> '' AND length(gerekce) <= 200),
  -- Seçim metinleri, yazma isteğindeki biçimiyle.
  farklar text NOT NULL,
  girdiler text NOT NULL,
  onler text NOT NULL,
  bitmis text NOT NULL,
  hammadde text CONSTRAINT smartes_devreye_alma_istegi_hammadde CHECK (hammadde IN ('dus', 'dusme')),
  bitmis_karari text CONSTRAINT smartes_devreye_alma_istegi_bitmis_karari CHECK (bitmis_karari IN ('gir', 'girme')),
  -- Yazılacak satırlar hazırlandığından beri değiştiyse istek onaylanmaz.
  satir_ozeti text NOT NULL CONSTRAINT smartes_devreye_alma_istegi_satir_ozeti CHECK (length(satir_ozeti) = 64),
  zaman timestamptz NOT NULL DEFAULT now(),
  durum text NOT NULL DEFAULT 'bekliyor' CONSTRAINT smartes_devreye_alma_istegi_durum CHECK (durum IN ('bekliyor', 'onaylandi', 'reddedildi', 'geri_cekildi')),
  karar_kisi_id int REFERENCES kisi (id),
  karar_zamani timestamptz,
  karar_notu text CONSTRAINT smartes_devreye_alma_istegi_not CHECK (btrim(karar_notu) <> '' AND length(karar_notu) <= 200),
  devreye_alma_id int CONSTRAINT smartes_devreye_alma_istegi_alma_tek UNIQUE REFERENCES smartes_devreye_alma (id),
  CONSTRAINT smartes_devreye_alma_istegi_karar CHECK ((durum = 'bekliyor') = (karar_kisi_id IS NULL) AND (durum = 'bekliyor') = (karar_zamani IS NULL)),
  -- Onaylayan ve reddeden hazırlayandan başkasıdır; yalnız hazırlayan geri çeker.
  CONSTRAINT smartes_devreye_alma_istegi_ikinci_kisi CHECK (durum = 'bekliyor' OR (durum = 'geri_cekildi') = (karar_kisi_id = hazirlayan_kisi_id)),
  CONSTRAINT smartes_devreye_alma_istegi_alma CHECK ((durum = 'onaylandi') = (devreye_alma_id IS NOT NULL)),
  CONSTRAINT smartes_devreye_alma_istegi_ret CHECK ((durum = 'reddedildi') = (karar_notu IS NOT NULL))
);
CREATE UNIQUE INDEX smartes_devreye_alma_istegi_tek_bekleyen ON smartes_devreye_alma_istegi (uretim_emri_id) WHERE durum = 'bekliyor';
CREATE INDEX smartes_devreye_alma_istegi_emir_idx ON smartes_devreye_alma_istegi (uretim_emri_id, id);
