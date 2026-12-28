-- Bölünmüş işte bir makine dururken öteki sürer (5445). Duruş üretim olayına yazılsa işin çalışma hâlini son olaydan okuyan her sorgu süren
-- işi durmuş sayardı; bu yüzden duran makinenin (kişiye verilen payda kişinin) duruşu ayrı satırdır. Yeni ve boş tablo; var olan satır değişmez.
CREATE TABLE uretim_emirleri_pay_durusu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uretim_emri_id int NOT NULL REFERENCES uretim_emri,
  is_emri_id int NOT NULL REFERENCES uretim_emirleri_is_emri,
  istasyon_id int NOT NULL REFERENCES istasyon,
  -- Boş: kişiye verilen, makinesiz pay.
  makine_id int REFERENCES makine,
  durus_nedeni_id int NOT NULL REFERENCES durus_nedeni,
  -- Makineyi çalıştıran; makinesiz payda payın plandaki kişisi (payı ekipten başkası durdurup sürdürebilir).
  kisi_id int NOT NULL REFERENCES kisi,
  -- Aynı duruş adımın kendisine de yazıldıysa o olay: süre okuyan sorgular olayı değil bu satırı sayar.
  olay_id int REFERENCES uretim_olayi,
  baslangic timestamptz NOT NULL,
  bitis timestamptz,
  CONSTRAINT uretim_emirleri_pay_durusu_sira CHECK (bitis >= baslangic)
);
-- Bir makinenin (makinesiz payda kişinin) aynı adımda tek açık duruşu olur.
CREATE UNIQUE INDEX uretim_emirleri_pay_durusu_acik ON uretim_emirleri_pay_durusu
  (is_emri_id, COALESCE(makine_id, 0), (CASE WHEN makine_id IS NULL THEN kisi_id ELSE 0 END)) WHERE bitis IS NULL;
CREATE INDEX uretim_emirleri_pay_durusu_emir_fk_idx ON uretim_emirleri_pay_durusu (uretim_emri_id);
CREATE INDEX uretim_emirleri_pay_durusu_istasyon_idx ON uretim_emirleri_pay_durusu (istasyon_id, baslangic);
CREATE INDEX uretim_emirleri_pay_durusu_makine_idx ON uretim_emirleri_pay_durusu (makine_id, baslangic) WHERE makine_id IS NOT NULL;
CREATE INDEX uretim_emirleri_pay_durusu_neden_fk_idx ON uretim_emirleri_pay_durusu (durus_nedeni_id);
CREATE INDEX uretim_emirleri_pay_durusu_olay_fk_idx ON uretim_emirleri_pay_durusu (olay_id) WHERE olay_id IS NOT NULL;

-- Adım çalışmaktan hangi yolla çıkarsa çıksın (bitiş, iptal, geri çekme) duruşları kapanır: bitiş anı varsa o anda, yoksa şimdi.
CREATE FUNCTION uretim_emirleri_pay_durusu_kapat_adim() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE uretim_emirleri_pay_durusu
     SET bitis = GREATEST(baslangic, COALESCE(NEW.bitis, clock_timestamp()))
   WHERE is_emri_id = NEW.id AND bitis IS NULL;
  RETURN NULL;
END
$$;
CREATE TRIGGER uretim_emirleri_pay_durusu_adim_cikti AFTER UPDATE OF durum ON uretim_emirleri_is_emri
  FOR EACH ROW WHEN (OLD.durum = 'calisiyor' AND NEW.durum <> 'calisiyor')
  EXECUTE FUNCTION uretim_emirleri_pay_durusu_kapat_adim();

-- İptal edilen ve partilere dağıtılan emrin adımları durum değiştirmeden kalabilir; duruşları emirle kapanır.
CREATE FUNCTION uretim_emirleri_pay_durusu_kapat_emir() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE uretim_emirleri_pay_durusu SET bitis = GREATEST(baslangic, COALESCE(NEW.iptal, NEW.bitis, clock_timestamp()))
   WHERE uretim_emri_id = NEW.id AND bitis IS NULL;
  RETURN NULL;
END
$$;
CREATE TRIGGER uretim_emirleri_pay_durusu_emir_cikti AFTER UPDATE OF durum, ust_kayit ON uretim_emri
  FOR EACH ROW WHEN ((OLD.durum = 'basladi' AND NEW.durum <> 'basladi') OR (NEW.ust_kayit AND NOT OLD.ust_kayit))
  EXECUTE FUNCTION uretim_emirleri_pay_durusu_kapat_emir();
