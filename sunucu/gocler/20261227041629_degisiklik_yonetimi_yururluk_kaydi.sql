-- 4952: değişiklik emri olmadan yürürlüğe giren revizyonun kaydı ve sonradan toplanan dört birim onayı. Yalnız ekleme: dört yeni tablo;
-- imza tablosu talebin yanında bu kayda da bağlanır, var olan satırlar değişmez. Göçten önce girmiş revizyonlara kayıt uydurulmaz.
CREATE TABLE degisiklik_yonetimi_yururluk_kaydi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tur text NOT NULL CONSTRAINT degisiklik_yonetimi_yururluk_kaydi_tur_degeri CHECK (
    tur IN ('teknik-resim', 'rota-operasyon', 'rota-sure', 'nc-programi', 'pfmea', 'kontrol-plani', 'markalama')
  ),
  eski_etiket text CONSTRAINT degisiklik_yonetimi_yururluk_kaydi_eski_etiket_bicimi CHECK (btrim(eski_etiket) <> ''),
  etiket text NOT NULL CONSTRAINT degisiklik_yonetimi_yururluk_kaydi_etiket_bicimi CHECK (btrim(etiket) <> ''),
  -- Yürürlüğe alma anındaki ayar; ayar sonra değişse de kayıt değişmez.
  kip text NOT NULL CONSTRAINT degisiklik_yonetimi_yururluk_kaydi_kip_degeri CHECK (kip IN ('uyar', 'gec')),
  hal text NOT NULL CONSTRAINT degisiklik_yonetimi_yururluk_kaydi_hal_degeri CHECK (
    hal IN ('onay_istenmedi', 'bekliyor', 'onaylandi', 'emirle_onaylandi', 'reddedildi', 'kabul_edildi', 'yerine_gecti')
  ),
  alan_kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  -- Eski ve yeni değerler yürürlüğe alma anında metin olarak yazılır: kaynak kayıtlar sonra değişse de geçmiş okunur.
  degisenler jsonb NOT NULL CONSTRAINT degisiklik_yonetimi_yururluk_kaydi_degisenler_bicimi CHECK (jsonb_typeof(degisenler) = 'array'),
  degisen_toplam int NOT NULL,
  -- Revizyonu sonradan yayına alan emir. Dört birimin ya da görevlinin verdiği karar emirle değişmez, kayıt yalnız emre bağlanır.
  emir_id int REFERENCES degisiklik_yonetimi_emir,
  kabul_eden_kisi_id int REFERENCES kisi,
  kabul_zamani timestamptz,
  kabul_gerekcesi text CONSTRAINT degisiklik_yonetimi_yururluk_kaydi_gerekce_bicimi CHECK (btrim(kabul_gerekcesi) <> '' AND char_length(kabul_gerekcesi) <= 1000),
  CONSTRAINT degisiklik_yonetimi_yururluk_kaydi_kip_hali CHECK (
    CASE kip WHEN 'gec' THEN hal IN ('onay_istenmedi', 'emirle_onaylandi') ELSE hal <> 'onay_istenmedi' END
  ),
  CONSTRAINT degisiklik_yonetimi_yururluk_kaydi_toplam CHECK (degisen_toplam >= jsonb_array_length(degisenler)),
  CONSTRAINT degisiklik_yonetimi_yururluk_kaydi_emir_hali CHECK (
    CASE WHEN hal = 'emirle_onaylandi' THEN emir_id IS NOT NULL ELSE emir_id IS NULL OR hal IN ('onaylandi', 'kabul_edildi') END
  ),
  CONSTRAINT degisiklik_yonetimi_yururluk_kaydi_kabul CHECK (
    num_nonnulls(kabul_eden_kisi_id, kabul_zamani, kabul_gerekcesi) = CASE WHEN hal = 'kabul_edildi' THEN 3 ELSE 0 END
  )
);
CREATE INDEX degisiklik_yonetimi_yururluk_kaydi_acik ON degisiklik_yonetimi_yururluk_kaydi (zaman) WHERE hal IN ('bekliyor', 'reddedildi');

-- Revizyon parça başına bir kez kayda girer: yürürlükten inip yeniden alınan revizyon ikinci kayıt açmaz.
CREATE TABLE degisiklik_yonetimi_yururluk_parcasi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kayit_id int NOT NULL REFERENCES degisiklik_yonetimi_yururluk_kaydi,
  -- Yabancı anahtarı yoktur: yanlış açılmış kartın iptali silme denemesiyle sınanır; bu kendiliğinden yazılan iz iptali engellemez.
  malzeme_id int NOT NULL CONSTRAINT degisiklik_yonetimi_yururluk_parcasi_malzeme_pozitif CHECK (malzeme_id > 0),
  oge_turu text NOT NULL CONSTRAINT degisiklik_yonetimi_yururluk_parcasi_oge_degeri CHECK (
    oge_turu IN ('cizim', 'rota', 'nc-programi', 'pfmea', 'kontrol-plani', 'markalama-tanimi')
  ),
  -- Revizyon sahibi modülün kaydıdır; öteki öğe tablolarındaki gibi yabancı anahtarı yoktur.
  revizyon_id int NOT NULL CONSTRAINT degisiklik_yonetimi_yururluk_parcasi_revizyon_pozitif CHECK (revizyon_id > 0),
  revizyon_surumu int,
  -- Bu parçada aynı türden başka bir revizyon yürürlüğe girdiği an; boşsa bu revizyon yürürlüktedir.
  yerine_zamani timestamptz,
  CONSTRAINT degisiklik_yonetimi_yururluk_parcasi_tek UNIQUE NULLS NOT DISTINCT (oge_turu, revizyon_id, revizyon_surumu, malzeme_id),
  CONSTRAINT degisiklik_yonetimi_yururluk_parcasi_kayit_tek UNIQUE (kayit_id, malzeme_id)
);
CREATE INDEX degisiklik_yonetimi_yururluk_parcasi_malzeme_ara ON degisiklik_yonetimi_yururluk_parcasi (malzeme_id, oge_turu) WHERE yerine_zamani IS NULL;

-- Yürürlüğe alındığında parçanın müşteri onayı bekleyen talepleri.
CREATE TABLE degisiklik_yonetimi_yururluk_musteri_onayi (
  kayit_id int NOT NULL REFERENCES degisiklik_yonetimi_yururluk_kaydi,
  talep_id int NOT NULL REFERENCES degisiklik_yonetimi_talep,
  PRIMARY KEY (kayit_id, talep_id)
);
CREATE INDEX degisiklik_yonetimi_yururluk_musteri_onayi_talep ON degisiklik_yonetimi_yururluk_musteri_onayi (talep_id);

-- Kayıt silinmez ve içeriği değişmez; yalnız hâli ilerler.
CREATE FUNCTION degisiklik_yonetimi_yururluk_degismez() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ilerleyen text[] := CASE TG_TABLE_NAME
  WHEN 'degisiklik_yonetimi_yururluk_kaydi' THEN ARRAY['hal', 'emir_id', 'kabul_eden_kisi_id', 'kabul_zamani', 'kabul_gerekcesi']
  WHEN 'degisiklik_yonetimi_yururluk_parcasi' THEN ARRAY['yerine_zamani'] ELSE ARRAY[]::text[] END;
BEGIN
  IF TG_OP = 'DELETE' OR (to_jsonb(NEW) - ilerleyen) IS DISTINCT FROM (to_jsonb(OLD) - ilerleyen) THEN
    RAISE EXCEPTION 'Yürürlük kaydı silinmez ve içeriği değişmez (%)', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER degisiklik_yonetimi_yururluk_kaydi_degismez BEFORE UPDATE OR DELETE ON degisiklik_yonetimi_yururluk_kaydi
  FOR EACH ROW EXECUTE FUNCTION degisiklik_yonetimi_yururluk_degismez();
CREATE TRIGGER degisiklik_yonetimi_yururluk_parcasi_degismez BEFORE UPDATE OR DELETE ON degisiklik_yonetimi_yururluk_parcasi
  FOR EACH ROW EXECUTE FUNCTION degisiklik_yonetimi_yururluk_degismez();
CREATE TRIGGER degisiklik_yonetimi_yururluk_musteri_onayi_degismez BEFORE UPDATE OR DELETE ON degisiklik_yonetimi_yururluk_musteri_onayi
  FOR EACH ROW EXECUTE FUNCTION degisiklik_yonetimi_yururluk_degismez();
CREATE TRIGGER degisiklik_yonetimi_yururluk_kaydi_bosaltilmaz BEFORE TRUNCATE ON degisiklik_yonetimi_yururluk_kaydi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER degisiklik_yonetimi_yururluk_parcasi_bosaltilmaz BEFORE TRUNCATE ON degisiklik_yonetimi_yururluk_parcasi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER degisiklik_yonetimi_yururluk_musteri_onayi_bosaltilmaz BEFORE TRUNCATE ON degisiklik_yonetimi_yururluk_musteri_onayi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Malzemeden bağı kaldırılan teknik resmin o an yayındaki revizyonu. Bağ satırı silindiği için iz burada kalır: sonraki resim ilk
-- revizyon sayılmaz, aynı revizyonun yeniden bağlanması dönüştür. Göçten önce kaldırılmış bağlar bilinmez. Malzemeye yabancı anahtar
-- yoktur (yanlış açılmış kartın iptalini engellemesin).
CREATE TABLE belge_merkezi_kaldirilan_resim (
  malzeme_id int NOT NULL CONSTRAINT belge_merkezi_kaldirilan_resim_malzeme_pozitif CHECK (malzeme_id > 0),
  revizyon_id int NOT NULL REFERENCES belge_merkezi_revizyon,
  zaman timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (malzeme_id, revizyon_id)
);
CREATE INDEX belge_merkezi_kaldirilan_resim_revizyon ON belge_merkezi_kaldirilan_resim (revizyon_id);
CREATE TRIGGER belge_merkezi_kaldirilan_resim_yalniz_ekleme BEFORE UPDATE OR DELETE ON belge_merkezi_kaldirilan_resim
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER belge_merkezi_kaldirilan_resim_bosaltilmaz BEFORE TRUNCATE ON belge_merkezi_kaldirilan_resim
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

ALTER TABLE degisiklik_yonetimi_kurul_imzasi
  ALTER COLUMN talep_id DROP NOT NULL,
  ADD COLUMN yururluk_kaydi_id int REFERENCES degisiklik_yonetimi_yururluk_kaydi,
  ADD CONSTRAINT degisiklik_yonetimi_kurul_imzasi_konu CHECK (num_nonnulls(talep_id, yururluk_kaydi_id) = 1),
  ADD CONSTRAINT degisiklik_yonetimi_kurul_imzasi_kayit_birim_tek UNIQUE (yururluk_kaydi_id, birim);
CREATE UNIQUE INDEX degisiklik_yonetimi_kurul_imzasi_kayit_kisi_tek ON degisiklik_yonetimi_kurul_imzasi (yururluk_kaydi_id, kisi_id) WHERE NOT yerine;
