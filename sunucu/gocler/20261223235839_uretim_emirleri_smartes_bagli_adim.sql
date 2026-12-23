-- 4850: CORE'a devralınan emirde adım silinebilir; SmartES satırına bağlı adım silinirse o satırın adedi yazılacak yer bulamaz. Yalnız işlev gövdesi değişir.
CREATE OR REPLACE FUNCTION uretim_emirleri_is_emri_smartes_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF uretim_emri_smartes_yazari_mi() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF (TG_OP = 'INSERT' AND NEW.smartes_id IS NOT NULL) OR (TG_OP = 'UPDATE' AND NEW.smartes_id IS DISTINCT FROM OLD.smartes_id) THEN
    PERFORM uretim_emri_smartes_reddi('Adımın SmartES bağı yalnız senkronla yazılır');
  END IF;
  IF TG_OP = 'DELETE' AND OLD.smartes_id IS NOT NULL THEN
    PERFORM uretim_emri_smartes_reddi('SmartES satırına bağlı adım silinmez; SmartES adedi bu adıma yazılır');
  END IF;
  IF TG_OP <> 'UPDATE' THEN
    IF uretim_emri_smartes_kaynakli_mi(CASE WHEN TG_OP = 'DELETE' THEN OLD.uretim_emri_id ELSE NEW.uretim_emri_id END) THEN
      PERFORM uretim_emri_smartes_reddi('SmartES''ten gelen emrin adımı CORE''da değiştirilemez');
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF (to_jsonb(NEW) - 'surum') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'surum') THEN RETURN NEW; END IF;
  -- 4770 D4 telafisi: CORE'dan yazılan adet farkı yalnız sağlam adedi değiştirir.
  IF uretim_emri_smartes_telafisi_mi() AND (to_jsonb(NEW) - ARRAY['surum', 'saglam_adet']) IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY['surum', 'saglam_adet']) THEN
    RETURN NEW;
  END IF;
  -- Adım başka emre taşınmaz; SmartES emrinde yalnız SmartES'te olmayan adımın işi (durum, sayaç, kaynak) değişir, yeri değişmez.
  IF uretim_emri_smartes_kaynakli_mi(NEW.uretim_emri_id) OR uretim_emri_smartes_kaynakli_mi(OLD.uretim_emri_id) THEN
    IF OLD.smartes_id IS NOT NULL OR NEW.uretim_emri_id IS DISTINCT FROM OLD.uretim_emri_id OR NEW.sira IS DISTINCT FROM OLD.sira
       OR NEW.op_no IS DISTINCT FROM OLD.op_no OR NEW.operasyon_tipi_id IS DISTINCT FROM OLD.operasyon_tipi_id THEN
      PERFORM uretim_emri_smartes_reddi('SmartES''ten gelen emrin adımı CORE''da değiştirilemez');
    END IF;
  END IF;
  RETURN NEW;
END
$$;
