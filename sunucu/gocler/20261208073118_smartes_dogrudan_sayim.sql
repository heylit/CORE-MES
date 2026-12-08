-- 4277: SmartES sayımı onaysız yazılabilir; kuyruk satırı doğduğu kipi, yazılma ve bekleme durumunu, yeniden deneme izini ve gerçek SmartES anını taşır.
-- Yalnız ekler ve kısıtları genişletir; var olan satırlar doğrudan=false ile yeni kısıtları sağlar, veri yeniden yazılmaz.
ALTER TABLE smartes_adet_onayi
  ADD COLUMN dogrudan boolean NOT NULL DEFAULT false,
  -- Yazılmayı bekleme nedeni: kişi ya da fire eşlemesi yok, ya da sayaç sıfırlanması gibi büyük düşüş (insan onayı ister).
  ADD COLUMN bekleme text CONSTRAINT smartes_adet_onayi_bekleme CHECK (bekleme IS NULL OR bekleme IN ('kisi-eslenmedi', 'fire-eslenmedi', 'eksi-fark')),
  ADD COLUMN hata text CONSTRAINT smartes_adet_onayi_hata CHECK (hata IS NULL OR (btrim(hata) <> '' AND length(hata) <= 2000)),
  -- Kayıt anı emrin son olayına yaslanırsa SmartES'teki gerçek an izde kalır.
  ADD COLUMN kaynak_ani timestamptz,
  -- Sayımın kişisi bu SmartES kullanıcısının eşlendiği kişidir; eşleme fark okunduktan sonra gelebilir.
  ADD COLUMN smartes_kullanici text CONSTRAINT smartes_adet_onayi_smartes_kullanici CHECK (smartes_kullanici IS NULL OR length(smartes_kullanici) <= 200),
  -- Fire satırında kullanıcının alındığı SmartES iş emri durumu satırı.
  ADD COLUMN kisi_kaynagi bigint CONSTRAINT smartes_adet_onayi_kisi_kaynagi CHECK (kisi_kaynagi IS NULL OR kisi_kaynagi > 0),
  ADD COLUMN deneme_zamani timestamptz,
  ADD COLUMN deneme_sayisi int NOT NULL DEFAULT 0 CONSTRAINT smartes_adet_onayi_deneme_sayisi CHECK (deneme_sayisi >= 0);

ALTER TABLE smartes_adet_onayi DROP CONSTRAINT smartes_adet_onayi_durum;
ALTER TABLE smartes_adet_onayi ADD CONSTRAINT smartes_adet_onayi_durum
  CHECK (durum IN ('bekliyor', 'onaylandi', 'reddedildi', 'yazildi', 'hata'));
-- Yazılan satırda karar veren sayımın kişisidir (SmartES kullanıcı eşlemesi); bekleyen ve hatalı satırda yoktur.
ALTER TABLE smartes_adet_onayi DROP CONSTRAINT smartes_adet_onayi_karar_butun;
ALTER TABLE smartes_adet_onayi ADD CONSTRAINT smartes_adet_onayi_karar_butun
  CHECK ((durum IN ('bekliyor', 'hata')) = (karar_veren_kisi_id IS NULL) AND (karar_veren_kisi_id IS NULL) = (karar_zamani IS NULL));
ALTER TABLE smartes_adet_onayi ADD CONSTRAINT smartes_adet_onayi_hata_butun CHECK ((durum = 'hata') = (hata IS NOT NULL));
ALTER TABLE smartes_adet_onayi ADD CONSTRAINT smartes_adet_onayi_bekleme_durumu CHECK (bekleme IS NULL OR durum = 'bekliyor');
-- Onay kipinde doğan satır yalnız kişi kararıyla kapanır; kendiliğinden yazılmaz ve hata almaz.
ALTER TABLE smartes_adet_onayi ADD CONSTRAINT smartes_adet_onayi_dogrudan_durumu CHECK (dogrudan OR durum NOT IN ('yazildi', 'hata'));

-- Her okuma turu yazılacak doğrudan satırları okur.
CREATE INDEX smartes_adet_onayi_dogrudan ON smartes_adet_onayi (id) WHERE dogrudan AND durum IN ('bekliyor', 'hata');
