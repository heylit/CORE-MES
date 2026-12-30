-- 5682: üretim emrinin bir operasyonuna yazılan numune planı, parçanın planının yerine yalnız o emirde geçer. Kuralı boş (NULL) satır, kişinin
-- parçanın planına döndüğünü söyler; satır silinmez ki sürüm geri sarmasın. İş emri silinirse satır emirde operasyonuyla kalır ve aynı operasyon
-- yeniden açılınca ona geçer.
CREATE TABLE kalite_merkezi_emir_plani (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uretim_emri_id int NOT NULL CONSTRAINT kalite_merkezi_emir_plani_emir REFERENCES uretim_emri (id) ON DELETE CASCADE,
  is_emri_id int CONSTRAINT kalite_merkezi_emir_plani_adim_tek UNIQUE
    CONSTRAINT kalite_merkezi_emir_plani_adim REFERENCES uretim_emirleri_is_emri (id) ON DELETE SET NULL,
  op_no int NOT NULL CONSTRAINT kalite_merkezi_emir_plani_op CHECK (op_no > 0),
  operasyon_id int CONSTRAINT kalite_merkezi_emir_plani_operasyon REFERENCES rota_op_numarasi (id),
  kurallar jsonb CONSTRAINT kalite_merkezi_emir_plani_kurallar CHECK (kurallar IS NULL OR jsonb_typeof(kurallar) = 'array'),
  surum int NOT NULL DEFAULT 1 CONSTRAINT kalite_merkezi_emir_plani_surum CHECK (surum > 0),
  guncelleyen_id int NOT NULL CONSTRAINT kalite_merkezi_emir_plani_kisi REFERENCES kisi (id),
  guncellendi timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kalite_merkezi_emir_plani_emir_idx ON kalite_merkezi_emir_plani (uretim_emri_id);
CREATE INDEX kalite_merkezi_emir_plani_operasyon_idx ON kalite_merkezi_emir_plani (operasyon_id);
CREATE INDEX kalite_merkezi_emir_plani_bosta_idx ON kalite_merkezi_emir_plani (id) WHERE is_emri_id IS NULL AND kurallar IS NOT NULL;
