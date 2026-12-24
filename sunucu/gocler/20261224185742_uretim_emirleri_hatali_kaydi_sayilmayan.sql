-- 4988: önceki operasyonda sayılmamış parça hatalı ayrılırken nedeni yazılır; kalite kararı verirken görür. Yalnız ekleme: iki boş sütun.
-- sayilmayan_adet boşsa kayıt bu göçten öncedir, 0 ise sayılmayan yoktur. Nedensiz sayılmayan yalnız SmartES'ten gelen kayıttır: soracak yer yok.
ALTER TABLE uretim_emirleri_hatali_kaydi
  ADD COLUMN sayilmayan_adet int,
  ADD COLUMN sayilmayan_nedeni text,
  ADD CONSTRAINT uretim_emirleri_hatali_kaydi_sayilmayan CHECK (sayilmayan_adet BETWEEN 0 AND adet),
  ADD CONSTRAINT uretim_emirleri_hatali_kaydi_sayilmayan_nedeni CHECK (sayilmayan_nedeni IS NULL OR (COALESCE(sayilmayan_adet, 0) > 0 AND btrim(sayilmayan_nedeni) <> ''));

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
           OLD.hurda_nedeni_id, OLD.adet, OLD.aciklama, OLD.kisi_id, OLD.zaman, OLD.makine_id, OLD.sayilmayan_adet, OLD.sayilmayan_nedeni, OLD.karar_kisi_id, OLD.karar_zamani, OLD.karar_notu, OLD.ncr_kimlik)
          IS DISTINCT FROM
          (NEW.id, NEW.uretim_emri_id, NEW.is_emri_id, NEW.hedef_emir_id, NEW.kalite_is_emri_id, NEW.rework_is_emri_id, NEW.tekrar_is_emri_id,
           NEW.hurda_nedeni_id, NEW.adet, NEW.aciklama, NEW.kisi_id, NEW.zaman, NEW.makine_id, NEW.sayilmayan_adet, NEW.sayilmayan_nedeni, NEW.karar_kisi_id, NEW.karar_zamani, NEW.karar_notu, NEW.ncr_kimlik) THEN
      RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi: yalnız kararsız satır bir kez iptal edilir' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.karar IS NOT NULL OR NEW.karar IS NULL
     OR (OLD.id, OLD.uretim_emri_id, OLD.is_emri_id, OLD.hedef_emir_id, OLD.kalite_is_emri_id, OLD.hurda_nedeni_id,
         OLD.adet, OLD.aciklama, OLD.kisi_id, OLD.zaman, OLD.makine_id, OLD.sayilmayan_adet, OLD.sayilmayan_nedeni)
        IS DISTINCT FROM
        (NEW.id, NEW.uretim_emri_id, NEW.is_emri_id, NEW.hedef_emir_id, NEW.kalite_is_emri_id, NEW.hurda_nedeni_id,
         NEW.adet, NEW.aciklama, NEW.kisi_id, NEW.zaman, NEW.makine_id, NEW.sayilmayan_adet, NEW.sayilmayan_nedeni)
     OR ((NEW.rework_is_emri_id, NEW.tekrar_is_emri_id) IS DISTINCT FROM (OLD.rework_is_emri_id, OLD.tekrar_is_emri_id) AND NEW.karar = 'rework') THEN
    RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi: yalnız kararsız satıra bir kez karar yazılır' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
