-- 4827: bildirilen fason fazlasına "Fazla doğru" diyen kişi. Bildirim değişmediğinden kabul bildirime bağlıdır ve bir kez verilir.
CREATE TABLE uretim_emirleri_fason_fazla_kabulu (
  bildirim_id int PRIMARY KEY REFERENCES uretim_emirleri_fason_fazla_bildirimi,
  aciklama text CONSTRAINT uretim_emirleri_fason_fazla_kabulu_aciklama CHECK (btrim(aciklama) = aciklama AND length(aciklama) BETWEEN 1 AND 500),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL
);

CREATE TRIGGER uretim_emirleri_fason_fazla_kabulu_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_fason_fazla_kabulu
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_fason_fazla_kabulu_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_fason_fazla_kabulu
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
