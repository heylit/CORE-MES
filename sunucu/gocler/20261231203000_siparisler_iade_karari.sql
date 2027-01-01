-- 5818: müşteriden dönen parçanın yerine yenisi gidecek mi, satışın kararı. Her kayıt iadenin o andaki bütün kararıdır, son kayıt geçerlidir.
CREATE TABLE siparisler_iade_karari (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mal_kabul_satiri_id bigint NOT NULL REFERENCES stok_mal_kabul_satiri (id),
  siparis_satiri_id int NOT NULL REFERENCES siparisler_siparis_satiri (id),
  gonderilecek numeric(14, 3) NOT NULL CONSTRAINT siparisler_iade_karari_gonderilecek CHECK (gonderilecek >= 0),
  gonderilmeyecek numeric(14, 3) NOT NULL CONSTRAINT siparisler_iade_karari_gonderilmeyecek CHECK (gonderilmeyecek >= 0),
  neden text CONSTRAINT siparisler_iade_karari_neden CHECK (neden IN ('musteri_istemiyor', 'tutar_dusulecek', 'fazla_gonderilmisti', 'ayri_siparis', 'diger')),
  aciklama text CONSTRAINT siparisler_iade_karari_aciklama CHECK (aciklama IS NULL OR (btrim(aciklama) <> '' AND length(aciklama) <= 500)),
  -- Yenisini gönderme kararının kesintisiz başladığı an: ondan sonra giden parça önce iadenin yerine sayılır.
  gonderme_baslangici timestamptz,
  kisi_id int NOT NULL REFERENCES kisi,
  an timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT siparisler_iade_karari_neden_butun CHECK ((gonderilmeyecek > 0) = (neden IS NOT NULL)),
  CONSTRAINT siparisler_iade_karari_diger CHECK (neden IS DISTINCT FROM 'diger' OR aciklama IS NOT NULL),
  CONSTRAINT siparisler_iade_karari_baslangic CHECK ((gonderilecek > 0) = (gonderme_baslangici IS NOT NULL))
);
CREATE INDEX siparisler_iade_karari_satir_idx ON siparisler_iade_karari (mal_kabul_satiri_id, id);
CREATE INDEX siparisler_iade_karari_kalem_idx ON siparisler_iade_karari (siparis_satiri_id);
CREATE TRIGGER siparisler_iade_karari_degismez BEFORE UPDATE OR DELETE ON siparisler_iade_karari
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER siparisler_iade_karari_bosaltilmaz BEFORE TRUNCATE ON siparisler_iade_karari
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Bu göçten önce alınmış iade, karar verilmedikçe siparişin kalanını ve durumunu değiştirmez.
CREATE TABLE siparisler_iade_esigi (
  tek boolean PRIMARY KEY DEFAULT true CONSTRAINT siparisler_iade_esigi_tek CHECK (tek),
  an timestamptz NOT NULL DEFAULT now()
);
INSERT INTO siparisler_iade_esigi DEFAULT VALUES;
CREATE TRIGGER siparisler_iade_esigi_degismez BEFORE UPDATE OR DELETE ON siparisler_iade_esigi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
