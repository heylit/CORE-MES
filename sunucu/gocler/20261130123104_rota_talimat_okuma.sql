-- Talimat okuma defteri (3957, 3968 a): işi başlatan operatör iş emrinin talimat sürümünü okuduğunu onaylar. Talimat sahibi rota
-- olduğu için defter rotadadır. İş emri kimliği yabancı anahtarsız tutulur: uretim_emirleri rotaya bağlıdır, ters bağ döngü kurar.
-- Kayıt değişmez ve silinmez; aynı kişi aynı iş emrinde aynı talimat sürümünü bir kez onaylar.
CREATE TABLE rota_talimat_okuma (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  talimat_id int NOT NULL REFERENCES rota_talimati (id),
  is_emri_id int NOT NULL CONSTRAINT rota_talimat_okuma_is_emri CHECK (is_emri_id > 0),
  kisi_id int NOT NULL REFERENCES kisi,
  an timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rota_talimat_okuma_tekil UNIQUE (is_emri_id, talimat_id, kisi_id)
);
CREATE INDEX rota_talimat_okuma_talimat_idx ON rota_talimat_okuma (talimat_id);
CREATE INDEX rota_talimat_okuma_kisi_idx ON rota_talimat_okuma (kisi_id);

CREATE TRIGGER rota_talimat_okuma_degismez BEFORE UPDATE OR DELETE ON rota_talimat_okuma
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER rota_talimat_okuma_bosaltilmaz BEFORE TRUNCATE ON rota_talimat_okuma
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
