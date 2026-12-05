-- 4218 madde 2 a: reddedilen üretim komutu geri alındığı için iz bırakmıyordu; ret, çekirdek kancasıyla ayrı transaction'da buraya yazılır.
-- Reddedilen değer saklanmaz; emir, iş emri, istasyon ve makine yabancı anahtarsızdır: ret var olmayan kaydı da gösterebilir.
CREATE TABLE uretim_emirleri_ret_kaydi (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  zaman timestamptz NOT NULL DEFAULT now(),
  kisi_id int REFERENCES kisi,
  modul text NOT NULL CONSTRAINT uretim_emirleri_ret_kaydi_modul CHECK (modul ~ '^[a-z0-9-]{1,60}$'),
  yontem text NOT NULL CONSTRAINT uretim_emirleri_ret_kaydi_yontem CHECK (yontem IN ('POST', 'PUT', 'DELETE')),
  yol text NOT NULL CONSTRAINT uretim_emirleri_ret_kaydi_yol CHECK (yol ~ '^/' AND length(yol) <= 200),
  kod text NOT NULL CONSTRAINT uretim_emirleri_ret_kaydi_kod
    CHECK (kod IN ('DOGRULAMA', 'YETKI_YOK', 'BULUNAMADI', 'CAKISMA', 'BAGIMLI_KAYIT', 'GECERSIZ')),
  neden text NOT NULL CONSTRAINT uretim_emirleri_ret_kaydi_neden CHECK (btrim(neden) <> '' AND length(neden) <= 500),
  alan text CONSTRAINT uretim_emirleri_ret_kaydi_alan CHECK (length(alan) <= 200),
  kaynak text NOT NULL CONSTRAINT uretim_emirleri_ret_kaydi_kaynak CHECK (kaynak IN ('terminal', 'elle', 'smartes')),
  emir_id int CONSTRAINT uretim_emirleri_ret_kaydi_emir CHECK (emir_id > 0),
  is_emri_id int CONSTRAINT uretim_emirleri_ret_kaydi_is_emri CHECK (is_emri_id > 0),
  istasyon_id int CONSTRAINT uretim_emirleri_ret_kaydi_istasyon CHECK (istasyon_id > 0),
  makine_id int CONSTRAINT uretim_emirleri_ret_kaydi_makine CHECK (makine_id > 0)
);
-- Akış listesi zamana göre sayfalı okur; emir süzgeci emrin retlerini ayrıca arar.
CREATE INDEX uretim_emirleri_ret_kaydi_zaman ON uretim_emirleri_ret_kaydi (zaman, id);
CREATE INDEX uretim_emirleri_ret_kaydi_emir_zaman ON uretim_emirleri_ret_kaydi (emir_id, zaman) WHERE emir_id IS NOT NULL;
CREATE TRIGGER uretim_emirleri_ret_kaydi_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_ret_kaydi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_ret_kaydi_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_ret_kaydi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
