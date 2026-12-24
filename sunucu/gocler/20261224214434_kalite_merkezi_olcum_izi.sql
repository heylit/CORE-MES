-- 4877 D3a: ölçüm hangi adımda, hangi makinede ve hangi aletle yapıldığını taşır; kalibrasyonu uygunsuz çıkan aletin ölçümleri bulunur.
-- Bilinmeyen boş kalır, eski satır doldurulmaz. `iz_tutuldu` izin tutulmaya başladığı satırları ayırır; varsayılan ayrı komutla verilir ki
-- eski satırlar boş kalsın.
ALTER TABLE kalite_merkezi_olcum
  ADD COLUMN is_emri_id int CONSTRAINT kalite_merkezi_olcum_is_emri REFERENCES uretim_emirleri_is_emri (id),
  ADD COLUMN makine_id int CONSTRAINT kalite_merkezi_olcum_makine REFERENCES makine (id),
  ADD COLUMN olcu_aleti_id int CONSTRAINT kalite_merkezi_olcum_olcu_aleti REFERENCES olcu_aleti (id),
  ADD COLUMN iz_tutuldu boolean;
ALTER TABLE kalite_merkezi_olcum ALTER COLUMN iz_tutuldu SET DEFAULT true;
CREATE INDEX kalite_merkezi_olcum_is_emri_idx ON kalite_merkezi_olcum (is_emri_id) WHERE is_emri_id IS NOT NULL;
CREATE INDEX kalite_merkezi_olcum_makine_idx ON kalite_merkezi_olcum (makine_id) WHERE makine_id IS NOT NULL;
CREATE INDEX kalite_merkezi_olcum_olcu_aleti_idx ON kalite_merkezi_olcum (olcu_aleti_id, zaman) WHERE olcu_aleti_id IS NOT NULL;
CREATE INDEX kalite_merkezi_olcum_aletsiz_idx ON kalite_merkezi_olcum (zaman) WHERE olcu_aleti_id IS NULL;

-- Kalitenin, uygunsuz çıkan aletin ölçümleri için verdiği karar. `son_olcum_id` kararı verenin gördüğü son ölçümdür: sonra gelen ölçüm işi
-- yeniden açar. `onceki_uygun` kararın gördüğü aralığın başıdır, boşsa aralığın başı yoktu ve bütün geçmiş görülmüştür; aralık sonradan bundan
-- geriye uzarsa eklenen ölçümler yeniden iş olur. Kalibrasyon kaydı iptal edilirse karar geçmişte kalır.
CREATE TABLE kalite_merkezi_alet_etkisi_karari (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kalibrasyon_kaydi_id int NOT NULL CONSTRAINT kalite_merkezi_alet_etkisi_karari_kayit REFERENCES kalibrasyon_kaydi (id),
  son_olcum_id bigint NOT NULL CONSTRAINT kalite_merkezi_alet_etkisi_karari_olcum REFERENCES kalite_merkezi_olcum (id),
  onceki_uygun date,
  gerekce text NOT NULL CONSTRAINT kalite_merkezi_alet_etkisi_karari_gerekce CHECK (btrim(gerekce) <> '' AND length(gerekce) <= 500),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kalite_merkezi_alet_etkisi_karari_tek UNIQUE (kalibrasyon_kaydi_id, son_olcum_id)
);
CREATE INDEX kalite_merkezi_alet_etkisi_karari_olcum_idx ON kalite_merkezi_alet_etkisi_karari (son_olcum_id);
CREATE INDEX kalite_merkezi_alet_etkisi_karari_kisi_idx ON kalite_merkezi_alet_etkisi_karari (kisi_id);
CREATE TRIGGER kalite_merkezi_alet_etkisi_karari_degismez BEFORE UPDATE OR DELETE ON kalite_merkezi_alet_etkisi_karari
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER kalite_merkezi_alet_etkisi_karari_bosaltilmaz BEFORE TRUNCATE ON kalite_merkezi_alet_etkisi_karari
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
