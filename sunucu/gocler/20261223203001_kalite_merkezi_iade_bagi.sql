-- 4892: müşteri iadesinin mal kabul satırı ile uygunsuzluk kaydının bağı. Hatalı dönen parçanın kaydı kabulle birlikte açılır; kalite kararı
-- yeni kayıt açmaz, bu kaydı sürdürür. Yalnız eklenir.
CREATE TABLE kalite_merkezi_iade_bagi (
  mal_kabul_satiri_id bigint PRIMARY KEY REFERENCES stok_mal_kabul_satiri (id),
  ncr_kimlik text NOT NULL CONSTRAINT kalite_merkezi_iade_bagi_kimlik CHECK (btrim(ncr_kimlik) <> ''),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kalite_merkezi_iade_bagi_ncr_idx ON kalite_merkezi_iade_bagi (ncr_kimlik);
CREATE TRIGGER kalite_merkezi_iade_bagi_degismez BEFORE UPDATE OR DELETE ON kalite_merkezi_iade_bagi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER kalite_merkezi_iade_bagi_bosaltilmaz BEFORE TRUNCATE ON kalite_merkezi_iade_bagi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
