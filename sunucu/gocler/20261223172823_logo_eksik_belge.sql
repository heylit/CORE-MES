-- 4763: Logo siparişi eksik de olsa CORE'da görünür. Eksiği tamamlanmamış belge gerçek sipariş olmadan önce aynada ayrılmış CORE numarasıyla
-- bekler; açılmış siparişin sonradan eklenecek satırları da aynada sayılır. Yalnız ekler: hiçbir satır değişmez, silinmez.
ALTER TABLE logo_ayna
  -- CORE'un ortak sayacından ayrılan numara; belge tamamlanınca sipariş bu numarayla açılır. Boş: numara ayrılmadı.
  ADD COLUMN ayrilan_no text CONSTRAINT logo_ayna_ayrilan_no CHECK (ayrilan_no IS NULL OR (btrim(ayrilan_no) <> '' AND length(ayrilan_no) <= 64)),
  -- Açılmış siparişe henüz girmemiş Logo satırı sayısı.
  ADD COLUMN eksik_satir int NOT NULL DEFAULT 0 CONSTRAINT logo_ayna_eksik_satir CHECK (eksik_satir >= 0 AND (eksik_satir = 0 OR durum = 'alindi')),
  -- Eksiği CORE'da giderilmiş olabilir (kart ya da firma eklendi): iş sırayı ve aralığı beklemeden yeniden değerlendirir.
  ADD COLUMN yeniden_bak boolean NOT NULL DEFAULT false,
  -- Belge Logo'da değişti ama içeriği okunamadı: aynadaki satırlar eskidir, yeniden okunana kadar siparişe satır eklenmez.
  ADD COLUMN icerik_eski boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX logo_ayna_ayrilan_no_tek ON logo_ayna (tur, ayrilan_no) WHERE ayrilan_no IS NOT NULL;
CREATE INDEX logo_ayna_yeniden_bak_dizin ON logo_ayna (tur, id) WHERE yeniden_bak;

-- iptal: numara ayrılmış belge Logo'da iptal edildi ya da silindi; numara izlenebilsin diye satır silinmez.
ALTER TABLE logo_ayna DROP CONSTRAINT logo_ayna_durum;
ALTER TABLE logo_ayna ADD CONSTRAINT logo_ayna_durum CHECK (durum IN ('salt', 'bekliyor', 'alindi', 'hata', 'bagli', 'iptal'));
