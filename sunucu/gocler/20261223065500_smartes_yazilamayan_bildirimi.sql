-- 4761: SmartES sayımı yazılamayan üretim emri için tek açık bildirim. Kişi bildirimi okusa da emir takılı kaldıkça ikincisi açılmasın diye
-- emrin takıldığı ve bildirildiği an burada durur. Satır, emrin yazılamayan kaydı sürdükçe yaşar; kalmayınca silinir. Yalnız ekler.
CREATE TABLE smartes_yazilamayan_bildirimi (
  uretim_emri_id int CONSTRAINT smartes_yazilamayan_bildirimi_pk PRIMARY KEY
    CONSTRAINT smartes_yazilamayan_bildirimi_emir CHECK (uretim_emri_id > 0),
  goruldu timestamptz NOT NULL,
  bildirildi timestamptz,
  CONSTRAINT smartes_yazilamayan_bildirimi_sira CHECK (bildirildi IS NULL OR bildirildi >= goruldu)
);
