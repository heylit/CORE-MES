-- 4892: müşteri iadesinin hatalı adedine verilen kararlar. Bir iadeye birden çok karar yazılır (1 hurda, 2 yeniden işle); yeniden işlenen
-- adet yeniden kontrol edilir, sağlamı serbest kalır, hatalısı yeniden karar bekler. Satın alma lotunun tek kararı
-- kalite_merkezi_giris_karari'ndadır. Yalnız eklenir.
CREATE TABLE kalite_merkezi_iade_karari (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mal_kabul_satiri_id bigint NOT NULL REFERENCES stok_mal_kabul_satiri (id),
  asama text NOT NULL CONSTRAINT kalite_merkezi_iade_karari_asama CHECK (asama IN ('karar', 'yeniden_kontrol')),
  karar text CONSTRAINT kalite_merkezi_iade_karari_karar CHECK (karar IN ('kabul', 'sartli_kabul', 'yeniden_isle', 'hurda', 'geri_gonder')),
  miktar numeric(14, 3) CONSTRAINT kalite_merkezi_iade_karari_miktar CHECK (miktar > 0),
  saglam_miktar numeric(14, 3) CONSTRAINT kalite_merkezi_iade_karari_saglam CHECK (saglam_miktar >= 0),
  hatali_miktar numeric(14, 3) CONSTRAINT kalite_merkezi_iade_karari_hatali CHECK (hatali_miktar >= 0),
  irsaliye_no text CONSTRAINT kalite_merkezi_iade_karari_irsaliye CHECK (irsaliye_no IS NULL OR (btrim(irsaliye_no) <> '' AND length(irsaliye_no) <= 60)),
  ncr_kimlik text NOT NULL,
  ncr_no text NOT NULL,
  aciklama text CONSTRAINT kalite_merkezi_iade_karari_aciklama CHECK (aciklama IS NULL OR (btrim(aciklama) <> '' AND length(aciklama) <= 500)),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kalite_merkezi_iade_karari_karar_alanlari CHECK (asama <> 'karar' OR (
    karar IS NOT NULL AND miktar IS NOT NULL AND aciklama IS NOT NULL AND saglam_miktar IS NULL AND hatali_miktar IS NULL AND (karar = 'geri_gonder') = (irsaliye_no IS NOT NULL))),
  CONSTRAINT kalite_merkezi_iade_karari_kontrol_alanlari CHECK (asama <> 'yeniden_kontrol' OR (
    karar IS NULL AND miktar IS NULL AND irsaliye_no IS NULL AND saglam_miktar IS NOT NULL AND hatali_miktar IS NOT NULL AND saglam_miktar + hatali_miktar > 0))
);
CREATE INDEX kalite_merkezi_iade_karari_satir_idx ON kalite_merkezi_iade_karari (mal_kabul_satiri_id);
CREATE INDEX kalite_merkezi_iade_karari_ncr_idx ON kalite_merkezi_iade_karari (ncr_kimlik);
CREATE TRIGGER kalite_merkezi_iade_karari_degismez BEFORE UPDATE OR DELETE ON kalite_merkezi_iade_karari
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER kalite_merkezi_iade_karari_bosaltilmaz BEFORE TRUNCATE ON kalite_merkezi_iade_karari
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
