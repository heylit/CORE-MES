-- 4637 D6 (Hatalı −1, kullanıcı kararı 20.12 a; Risk plan koşulu 1): operatör son hatalı kaydını kalite karar vermeden iptal edebilir.
-- Yalnız ekleme: iki boş sütun, eski satırlar iptalsiz kalır. Satır yine silinmez; kararsız ve iptalsiz satıra bir kez ya karar ya iptal
-- yazılır, iptalli satır değişmez.
ALTER TABLE uretim_emirleri_hatali_kaydi
  ADD COLUMN iptal_zamani timestamptz,
  ADD COLUMN iptal_kisi_id int REFERENCES kisi,
  ADD CONSTRAINT uretim_emirleri_hatali_kaydi_iptal_alanlari CHECK ((iptal_zamani IS NULL) = (iptal_kisi_id IS NULL)),
  ADD CONSTRAINT uretim_emirleri_hatali_kaydi_iptal_kararsiz CHECK (iptal_zamani IS NULL OR karar IS NULL);
CREATE INDEX uretim_emirleri_hatali_kaydi_iptal_kisi_idx ON uretim_emirleri_hatali_kaydi (iptal_kisi_id);

CREATE OR REPLACE FUNCTION uretim_emirleri_hatali_kaydi_karar_bir_kez() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi satırı silinmez' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.iptal_zamani IS NOT NULL THEN
    RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi: iptal edilen satır değişmez' USING ERRCODE = 'P0001';
  END IF;
  -- İptal: kararsız satırda yalnız iptal sütunları yazılır.
  IF NEW.iptal_zamani IS NOT NULL THEN
    IF OLD.karar IS NOT NULL OR NEW.karar IS NOT NULL
       OR (OLD.id, OLD.uretim_emri_id, OLD.is_emri_id, OLD.hedef_emir_id, OLD.kalite_is_emri_id, OLD.rework_is_emri_id, OLD.tekrar_is_emri_id,
           OLD.hurda_nedeni_id, OLD.adet, OLD.aciklama, OLD.kisi_id, OLD.zaman, OLD.makine_id, OLD.karar_kisi_id, OLD.karar_zamani, OLD.karar_notu, OLD.ncr_kimlik)
          IS DISTINCT FROM
          (NEW.id, NEW.uretim_emri_id, NEW.is_emri_id, NEW.hedef_emir_id, NEW.kalite_is_emri_id, NEW.rework_is_emri_id, NEW.tekrar_is_emri_id,
           NEW.hurda_nedeni_id, NEW.adet, NEW.aciklama, NEW.kisi_id, NEW.zaman, NEW.makine_id, NEW.karar_kisi_id, NEW.karar_zamani, NEW.karar_notu, NEW.ncr_kimlik) THEN
      RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi: yalnız kararsız satır bir kez iptal edilir' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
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
