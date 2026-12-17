-- 4549: iş emrinin aday kaynakları (birincilin yanında öteki makine ya da kişi) ekranda düzenlenir; SmartES'ten gelen emrin iş emri
-- CORE'da değişmez (4531 D3a): adayları da yalnız senkronla yazılır.
CREATE FUNCTION uretim_emirleri_is_emri_adayi_smartes_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF uretim_emri_smartes_yazari_mi() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF (TG_OP <> 'DELETE' AND uretim_emri_smartes_kaynakli_mi((SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = NEW.is_emri_id)))
     OR (TG_OP <> 'INSERT' AND uretim_emri_smartes_kaynakli_mi((SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = OLD.is_emri_id))) THEN
    PERFORM uretim_emri_smartes_reddi('SmartES''ten gelen emrin iş emri adayı CORE''da değiştirilemez');
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;

CREATE TRIGGER uretim_emirleri_is_emri_adayi_smartes_kilidi BEFORE INSERT OR UPDATE OR DELETE ON uretim_emirleri_is_emri_adayi
  FOR EACH ROW EXECUTE FUNCTION uretim_emirleri_is_emri_adayi_smartes_kilidi();
