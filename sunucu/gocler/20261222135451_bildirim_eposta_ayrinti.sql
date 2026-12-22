-- E-postanın olay ayrıntısı (4686, ADR 0015 ek 5): varyant, firma, bağlı kayıt, tarih, kalemler. Satır gönderilince silinir, deftere yazılmaz.
-- Yalnız ekleyen: var olan satır NULL kalır ve bugünkü içerikle gider. Alan listesini sunucu şeması denetler; kısıt nesne olmayanı ve büyüğü reddeder.
ALTER TABLE bildirim_eposta_kuyrugu
  ADD COLUMN ayrinti jsonb
    CONSTRAINT bildirim_eposta_kuyrugu_ayrinti_nesne CHECK (jsonb_typeof(ayrinti) = 'object')
    CONSTRAINT bildirim_eposta_kuyrugu_ayrinti_boyut CHECK (octet_length(ayrinti::text) <= 16384);
