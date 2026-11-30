-- Kontrol planı yayın defteri (3998-4, karar 3998 b): parçanın kontrol planı yayınlanınca o anki içeriği donmuş bir revizyon olarak
-- saklanır; Değişiklik Yönetimi konfigürasyonu bu revizyonu kilitler. Revizyon parça başına 1'den artar; satır resme (çizim revizyonu)
-- ve yayın anındaki kontrol tablosu sürümüne bağlıdır. Defter yalnız eklenir: yayınlanmış revizyon değişmez, silinmez.
-- Yalnız yeni boş tablo; var olan hiçbir satır değişmez.

CREATE TABLE kalite_merkezi_kontrol_plani_yayin (
  malzeme_no int NOT NULL,
  revizyon int NOT NULL CONSTRAINT kalite_merkezi_kontrol_plani_yayin_revizyon CHECK (revizyon > 0),
  resim_id int NOT NULL REFERENCES kalite_merkezi_resim (id),
  kontrol_tablosu_surum int NOT NULL CONSTRAINT kalite_merkezi_kontrol_plani_yayin_surum CHECK (kontrol_tablosu_surum > 0),
  yayinlayan_kisi_id int NOT NULL REFERENCES kisi,
  yayin timestamptz NOT NULL DEFAULT now(),
  icerik jsonb NOT NULL,
  PRIMARY KEY (malzeme_no, revizyon)
);
CREATE INDEX kalite_merkezi_kontrol_plani_yayin_resim_idx ON kalite_merkezi_kontrol_plani_yayin (resim_id, revizyon DESC);
CREATE INDEX kalite_merkezi_kontrol_plani_yayin_yayinlayan_idx ON kalite_merkezi_kontrol_plani_yayin (yayinlayan_kisi_id);

CREATE TRIGGER kalite_merkezi_kontrol_plani_yayin_degismez BEFORE UPDATE OR DELETE ON kalite_merkezi_kontrol_plani_yayin
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER kalite_merkezi_kontrol_plani_yayin_bosaltilmaz BEFORE TRUNCATE ON kalite_merkezi_kontrol_plani_yayin
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
