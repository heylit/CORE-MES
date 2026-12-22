-- 4676: SmartES satırında kullanıcı kodu değil kullanıcı numarası ve adı gelir; ad kayıtta kalır, eşlenmemiş kullanıcının kaydı ayardaki
-- yedek kişiyle yazılınca işaretlenir. Yalnız ekler: var olan satırın değeri değişmez (ad boş, yedek kişi değil).
ALTER TABLE smartes_adet_onayi
  ADD COLUMN smartes_kullanici_adi text
    CONSTRAINT smartes_adet_onayi_smartes_kullanici_adi CHECK (smartes_kullanici_adi IS NULL OR length(smartes_kullanici_adi) <= 200),
  ADD COLUMN yedek_kisi boolean NOT NULL DEFAULT false
    CONSTRAINT smartes_adet_onayi_yedek_kisi CHECK (NOT yedek_kisi OR durum = 'yazildi'),
  -- Kayıt beklerken aynı adıma elle ya da terminalden sayım girilmiş: yazılır, "elle girişle çakışabilir" listesinde görünür.
  ADD COLUMN elle_giris boolean NOT NULL DEFAULT false
    CONSTRAINT smartes_adet_onayi_elle_giris CHECK (NOT elle_giris OR durum = 'yazildi');

CREATE INDEX smartes_adet_onayi_elle_giris_idx ON smartes_adet_onayi (karar_zamani) WHERE elle_giris;

ALTER TABLE smartes_hareket
  ADD COLUMN smartes_kullanici_adi text
    CONSTRAINT smartes_hareket_smartes_kullanici_adi CHECK (smartes_kullanici_adi IS NULL OR length(smartes_kullanici_adi) <= 200),
  ADD COLUMN yedek_kisi boolean NOT NULL DEFAULT false
    CONSTRAINT smartes_hareket_yedek_kisi CHECK (NOT yedek_kisi OR durum = 'yazildi'),
  -- Hareketin yazıldığı CORE adımı; Üretim akışı yedek kişi notunu adım ve anla bulur. Kart öncesi yazılmış hareketlerde boştur.
  ADD COLUMN is_emri_id int CONSTRAINT smartes_hareket_is_emri_id CHECK (is_emri_id IS NULL OR is_emri_id > 0);

CREATE INDEX smartes_hareket_yedek ON smartes_hareket (is_emri_id, an) WHERE yedek_kisi;
