-- 4850: CORE'a devralınmış emrin SmartES'teki var olan satırına giden adet ve kapanışın izi. Yalnız yeni tablo: var olan satır değişmez.
CREATE TABLE smartes_satir_guncelleme (
  is_emri_id int PRIMARY KEY CONSTRAINT smartes_satir_guncelleme_is_emri_id CHECK (is_emri_id > 0),
  smartes_id bigint NOT NULL CONSTRAINT smartes_satir_guncelleme_smartes_id CHECK (smartes_id > 0),
  -- Devralma anındaki emir adedi ve SmartES satırının adedi. Giden adet hep bu ikisinden hesaplanır: yinelenen istek adedi ikinci kez değiştirmez.
  core_taban int NOT NULL,
  smartes_taban int,
  -- SmartES'e bildirilmiş emir adedi.
  core_adet int NOT NULL,
  kapanis text CONSTRAINT smartes_satir_guncelleme_kapanis CHECK (kapanis IN ('bitti', 'pasif')),
  son_gonderim timestamptz,
  -- Son denemenin istediği ve gitmeme nedeni.
  denenen text,
  hata text CONSTRAINT smartes_satir_guncelleme_hata CHECK (btrim(hata) <> '' AND length(hata) <= 2000),
  ardisik_hata int NOT NULL DEFAULT 0 CONSTRAINT smartes_satir_guncelleme_ardisik_hata CHECK (ardisik_hata >= 0),
  sonraki_deneme timestamptz,
  CONSTRAINT smartes_satir_guncelleme_hata_butun CHECK ((hata IS NULL) = (sonraki_deneme IS NULL) AND (hata IS NULL) = (ardisik_hata = 0))
);
