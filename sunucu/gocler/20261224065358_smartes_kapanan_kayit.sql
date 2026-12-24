-- 4850: emir CORE'a devralınınca yazılmamış SmartES sayımı, firesi ve hareketi "kapandı" olur: silinmez, denenmez, onaylanmaz, bekleyen
-- sayılmaz. Yalnız ekler: var olan satırların değeri değişmez.
ALTER TABLE smartes_adet_onayi
  -- devralma: emir devralınırken eşitlendi; baska-kanal: çalışmayı terminal ya da elle giriş sayıyor.
  ADD COLUMN kapanma text CONSTRAINT smartes_adet_onayi_kapanma CHECK (kapanma IN ('devralma', 'baska-kanal'));
ALTER TABLE smartes_adet_onayi DROP CONSTRAINT smartes_adet_onayi_durum;
ALTER TABLE smartes_adet_onayi ADD CONSTRAINT smartes_adet_onayi_durum
  CHECK (durum IN ('bekliyor', 'onaylandi', 'reddedildi', 'yazildi', 'hata', 'kapandi'));
ALTER TABLE smartes_adet_onayi DROP CONSTRAINT smartes_adet_onayi_karar_butun;
ALTER TABLE smartes_adet_onayi ADD CONSTRAINT smartes_adet_onayi_karar_butun
  CHECK ((durum IN ('bekliyor', 'hata', 'kapandi')) = (karar_veren_kisi_id IS NULL) AND (durum IN ('bekliyor', 'hata')) = (karar_zamani IS NULL));
ALTER TABLE smartes_adet_onayi ADD CONSTRAINT smartes_adet_onayi_kapanma_butun CHECK ((durum = 'kapandi') = (kapanma IS NOT NULL));

ALTER TABLE smartes_hareket
  ADD COLUMN kapanma text CONSTRAINT smartes_hareket_kapanma CHECK (kapanma IN ('devralma', 'baska-kanal'));
ALTER TABLE smartes_hareket DROP CONSTRAINT smartes_hareket_durum;
ALTER TABLE smartes_hareket ADD CONSTRAINT smartes_hareket_durum
  CHECK (durum IN ('bekliyor', 'kisi-bekliyor', 'yazildi', 'hata', 'inceleme', 'kapandi'));
ALTER TABLE smartes_hareket ADD CONSTRAINT smartes_hareket_kapanma_butun CHECK ((durum = 'kapandi') = (kapanma IS NOT NULL));
