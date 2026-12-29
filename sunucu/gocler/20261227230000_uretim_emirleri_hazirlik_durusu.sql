-- Hazırlık sürerken makine de durabilir (5344). Duruş üretim olayına yazılmaz: işin çalışma hâlini son olaydan okuyan her sorgu başlamamış
-- işi durmuş sayardı. Yeni ve boş tablo; var olan satır değişmez. Hazırlık süresi bu aralıklar düşülerek okunur.
CREATE TABLE uretim_emirleri_hazirlik_durusu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uretim_emri_id int NOT NULL REFERENCES uretim_emri,
  is_emri_id int REFERENCES uretim_emirleri_is_emri,
  istasyon_id int NOT NULL REFERENCES istasyon,
  makine_id int REFERENCES makine,
  durus_nedeni_id int NOT NULL REFERENCES durus_nedeni,
  kisi_id int NOT NULL REFERENCES kisi,
  baslangic timestamptz NOT NULL,
  bitis timestamptz,
  CONSTRAINT uretim_emirleri_hazirlik_durusu_sira CHECK (bitis >= baslangic)
);
-- Bir işin aynı anda tek açık hazırlık duruşu olur.
CREATE UNIQUE INDEX uretim_emirleri_hazirlik_durusu_acik ON uretim_emirleri_hazirlik_durusu (uretim_emri_id, COALESCE(is_emri_id, 0)) WHERE bitis IS NULL;
CREATE INDEX uretim_emirleri_hazirlik_durusu_emir_idx ON uretim_emirleri_hazirlik_durusu (uretim_emri_id, is_emri_id, baslangic);
CREATE INDEX uretim_emirleri_hazirlik_durusu_is_emri_fk_idx ON uretim_emirleri_hazirlik_durusu (is_emri_id) WHERE is_emri_id IS NOT NULL;
CREATE INDEX uretim_emirleri_hazirlik_durusu_istasyon_idx ON uretim_emirleri_hazirlik_durusu (istasyon_id, baslangic);
CREATE INDEX uretim_emirleri_hazirlik_durusu_makine_idx ON uretim_emirleri_hazirlik_durusu (makine_id, baslangic) WHERE makine_id IS NOT NULL;
CREATE INDEX uretim_emirleri_hazirlik_durusu_neden_fk_idx ON uretim_emirleri_hazirlik_durusu (durus_nedeni_id);

-- Açık duruş, iş hazırlıktan hangi yolla çıkarsa çıksın kapanır (başlatma, iptal, geri çekme, partilere dağıtma, istasyon değişimi): durumu yazan yirmiden
-- çok yol var, biri unutulursa duruş sonsuza dek sürer. Geriye dönük başlatmada duruş kendi başında kapanır; başlatma bu yüzden reddedilmez.
CREATE FUNCTION uretim_emirleri_hazirlik_durusu_kapat_adim() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE uretim_emirleri_hazirlik_durusu
     SET bitis = GREATEST(baslangic, CASE WHEN NEW.durum IN ('calisiyor', 'tamam') THEN COALESCE(NEW.baslama, clock_timestamp()) ELSE clock_timestamp() END)
   WHERE is_emri_id = NEW.id AND bitis IS NULL;
  RETURN NULL;
END
$$;
CREATE TRIGGER uretim_emirleri_hazirlik_durusu_adim_cikti AFTER UPDATE OF durum, istasyon_id ON uretim_emirleri_is_emri
  FOR EACH ROW WHEN (OLD.durum = 'bekliyor' AND (NEW.durum <> 'bekliyor' OR NEW.istasyon_id IS DISTINCT FROM OLD.istasyon_id))
  EXECUTE FUNCTION uretim_emirleri_hazirlik_durusu_kapat_adim();

CREATE FUNCTION uretim_emirleri_hazirlik_durusu_kapat_emir() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Başlayan emrin bekleyen öteki adımında hazırlık sürebilir; emrin kendisi (adımsız eski emir) başladıysa kapanır. Partilere dağıtılan emir
  -- durum değiştirmez ama artık üretilmez: işi partilere geçer, bütün duruşları kapanır.
  UPDATE uretim_emirleri_hazirlik_durusu
     SET bitis = GREATEST(baslangic, CASE WHEN NEW.durum = 'basladi' AND NOT NEW.ust_kayit THEN COALESCE(NEW.baslama, clock_timestamp()) ELSE clock_timestamp() END)
   WHERE uretim_emri_id = NEW.id AND bitis IS NULL AND (NEW.durum <> 'basladi' OR NEW.ust_kayit OR is_emri_id IS NULL);
  RETURN NULL;
END
$$;
CREATE TRIGGER uretim_emirleri_hazirlik_durusu_emir_cikti AFTER UPDATE OF durum, ust_kayit ON uretim_emri
  FOR EACH ROW WHEN ((NEW.durum <> OLD.durum AND NEW.durum <> 'planli') OR (NEW.ust_kayit AND NOT OLD.ust_kayit))
  EXECUTE FUNCTION uretim_emirleri_hazirlik_durusu_kapat_emir();
