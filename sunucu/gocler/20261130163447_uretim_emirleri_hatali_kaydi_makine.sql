-- 4019: hatalı parça kaydı parçanın çıktığı makineyi taşır (bölünmüş adımda payın makinesi). Yalnız ekleme: eski satırlar boş kalır,
-- değer uydurulmaz. Makine kaydın değişmez sütunlarına girer; karar yazılırken değişmez.
ALTER TABLE uretim_emirleri_hatali_kaydi ADD COLUMN makine_id int REFERENCES makine;
CREATE INDEX uretim_emirleri_hatali_kaydi_makine_idx ON uretim_emirleri_hatali_kaydi (makine_id);

CREATE OR REPLACE FUNCTION uretim_emirleri_hatali_kaydi_karar_bir_kez() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi satırı silinmez' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.karar IS NOT NULL OR NEW.karar IS NULL
     OR (OLD.id, OLD.uretim_emri_id, OLD.is_emri_id, OLD.hedef_emir_id, OLD.kalite_is_emri_id, OLD.hurda_nedeni_id,
         OLD.adet, OLD.aciklama, OLD.kisi_id, OLD.zaman, OLD.makine_id)
        IS DISTINCT FROM
        (NEW.id, NEW.uretim_emri_id, NEW.is_emri_id, NEW.hedef_emir_id, NEW.kalite_is_emri_id, NEW.hurda_nedeni_id,
         NEW.adet, NEW.aciklama, NEW.kisi_id, NEW.zaman, NEW.makine_id)
     OR ((NEW.rework_is_emri_id, NEW.tekrar_is_emri_id) IS DISTINCT FROM (OLD.rework_is_emri_id, OLD.tekrar_is_emri_id) AND NEW.karar = 'rework') THEN
    RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi: yalnız kararsız satıra bir kez karar yazılır' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
