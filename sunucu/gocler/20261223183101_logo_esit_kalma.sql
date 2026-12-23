-- 4763: sipariş olmuş Logo belgesi Logo'da değişince, silinince ya da iptal edilince CORE siparişi ezilmez; fark kişi görene kadar burada durur.
-- Çift sayım şüphesinde "yeni sipariş olarak al" diyen kişi ve anı da belgede kalır. Yalnız ekler: hiçbir satır değişmez, silinmez.
ALTER TABLE logo_ayna
  -- Siparişe alındığından beri Logo'da değişenler: [{ref, kod, alan, eski, yeni}]. Kişi "Gördüm" deyince boşalır.
  ADD COLUMN logo_farklari jsonb NOT NULL DEFAULT '[]'::jsonb CONSTRAINT logo_ayna_logo_farklari CHECK (jsonb_typeof(logo_farklari) = 'array'),
  -- Siparişe alınmış belge Logo'da artık yok (tam okumada görüldü, tek tek doğrulandı).
  ADD COLUMN logoda_yok boolean NOT NULL DEFAULT false,
  -- Logo'da iptal edilen ya da silinen belgenin CORE siparişi iptal edilemedi: nedeni.
  ADD COLUMN logo_iptal_uyarisi text,
  ADD COLUMN cift_sayim_onaylayan int CONSTRAINT logo_ayna_cift_sayim_onaylayan REFERENCES kisi,
  ADD COLUMN cift_sayim_onayi timestamptz,
  ADD CONSTRAINT logo_ayna_cift_sayim CHECK ((cift_sayim_onaylayan IS NULL) = (cift_sayim_onayi IS NULL));
