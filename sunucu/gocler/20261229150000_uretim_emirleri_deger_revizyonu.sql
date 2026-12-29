-- Rota açık emre yeniden uygulanırken atlanan adım (başlamış, parçası istasyonda) eski değerleriyle kalır; değerlerin geldiği revizyonu taşır.
-- Boş: emrin kendi revizyonu. Sonraki uygulama, emirde değiştirilmiş alanı bununla ayırt eder.
ALTER TABLE uretim_emirleri_is_emri
  ADD COLUMN deger_revizyonu_id int CONSTRAINT uretim_emirleri_is_emri_deger_revizyonu REFERENCES rota_revizyonu (id);
CREATE INDEX uretim_emirleri_is_emri_deger_revizyonu_idx ON uretim_emirleri_is_emri (deger_revizyonu_id) WHERE deger_revizyonu_id IS NOT NULL;
