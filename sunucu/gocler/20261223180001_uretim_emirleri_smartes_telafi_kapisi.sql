-- 4770 D4: SmartES'in saydığı adımda CORE'dan yazılan adet farkı (telafi). SmartES yazarının işaretinden dardır: yalnız kaynağı 'telafi'
-- olan sayım, onun elle hareket kaydı ve bitmiş adım ile emrin sağlam adedi yazılır; öteki her yazma yine reddedilir. Yalnız fonksiyon
-- gövdeleri ve sayım kaynağının kısıtı değişir (veri yok).
ALTER TABLE uretim_sayimi DROP CONSTRAINT uretim_sayimi_kaynak_degeri;
ALTER TABLE uretim_sayimi
  ADD CONSTRAINT uretim_sayimi_kaynak_degeri CHECK (kaynak IN ('terminal', 'smartes', 'gecmis', 'elle', 'telafi')) NOT VALID;
ALTER TABLE uretim_sayimi VALIDATE CONSTRAINT uretim_sayimi_kaynak_degeri;

CREATE FUNCTION uretim_emri_smartes_telafisi_mi() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('tmiv2.smartes_yazar', true), '') = 'telafi'
$$;

CREATE OR REPLACE FUNCTION uretim_emri_smartes_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.acilis_kaynagi IS DISTINCT FROM OLD.acilis_kaynagi
     AND (OLD.acilis_kaynagi = 'smartes' OR NEW.acilis_kaynagi = 'smartes') THEN
    PERFORM uretim_emri_smartes_reddi('Emrin SmartES kaynağı değiştirilemez');
  END IF;
  IF uretim_emri_smartes_yazari_mi() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.acilis_kaynagi = 'smartes' THEN
    PERFORM uretim_emri_smartes_reddi('SmartES kaynaklı emir yalnız SmartES senkronunda açılır');
  END IF;
  IF TG_OP <> 'DELETE' AND (
    (uretim_emri_smartes_kaynakli_mi(NEW.ust_emir_id) AND (TG_OP = 'INSERT' OR NEW.ust_emir_id IS DISTINCT FROM OLD.ust_emir_id))
    OR (uretim_emri_smartes_kaynakli_mi(NEW.birlestigi_emir_id) AND (TG_OP = 'INSERT' OR NEW.birlestigi_emir_id IS DISTINCT FROM OLD.birlestigi_emir_id))
    OR (uretim_emri_smartes_kaynakli_mi(NEW.telafi_kaynak_emir_id) AND (TG_OP = 'INSERT' OR NEW.telafi_kaynak_emir_id IS DISTINCT FROM OLD.telafi_kaynak_emir_id))
    OR (uretim_emri_smartes_kaynakli_mi(NEW.besledigi_emir_id) AND (TG_OP = 'INSERT' OR NEW.besledigi_emir_id IS DISTINCT FROM OLD.besledigi_emir_id))
  ) THEN
    PERFORM uretim_emri_smartes_reddi('SmartES''ten gelen emir CORE''da bölünemez, birleştirilemez, başka emre bağlanamaz');
  END IF;
  IF TG_OP = 'DELETE' AND OLD.acilis_kaynagi = 'smartes' THEN
    PERFORM uretim_emri_smartes_reddi('SmartES''ten gelen emir CORE''da değiştirilemez');
  END IF;
  IF TG_OP = 'UPDATE' AND uretim_emri_smartes_telafisi_mi()
     AND (to_jsonb(NEW) - ARRAY['surum', 'saglam_adet']) IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY['surum', 'saglam_adet']) THEN
    RETURN NEW;
  END IF;
  -- İptal (durum 'iptal') türeyen alan değildir: SmartES emri CORE'da iptal edilmez.
  IF TG_OP = 'UPDATE' AND OLD.acilis_kaynagi = 'smartes'
     AND (to_jsonb(NEW) - ARRAY['surum', 'arsiv']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['surum', 'arsiv'])
     AND (NEW.durum = 'iptal'
       OR (to_jsonb(NEW) - ARRAY['surum', 'arsiv', 'durum', 'calisma', 'baslama', 'bitis', 'saglam_adet', 'istasyon_id'])
          IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['surum', 'arsiv', 'durum', 'calisma', 'baslama', 'bitis', 'saglam_adet', 'istasyon_id'])
       OR NOT uretim_emri_core_adimi_var_mi(OLD.id)) THEN
    PERFORM uretim_emri_smartes_reddi('SmartES''ten gelen emir CORE''da değiştirilemez');
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;

CREATE OR REPLACE FUNCTION uretim_emirleri_is_emri_smartes_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF uretim_emri_smartes_yazari_mi() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF (TG_OP = 'INSERT' AND NEW.smartes_id IS NOT NULL) OR (TG_OP = 'UPDATE' AND NEW.smartes_id IS DISTINCT FROM OLD.smartes_id) THEN
    PERFORM uretim_emri_smartes_reddi('Adımın SmartES bağı yalnız senkronla yazılır');
  END IF;
  IF TG_OP <> 'UPDATE' THEN
    IF uretim_emri_smartes_kaynakli_mi(CASE WHEN TG_OP = 'DELETE' THEN OLD.uretim_emri_id ELSE NEW.uretim_emri_id END) THEN
      PERFORM uretim_emri_smartes_reddi('SmartES''ten gelen emrin adımı CORE''da değiştirilemez');
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF (to_jsonb(NEW) - 'surum') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'surum') THEN RETURN NEW; END IF;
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

-- Kayıt kapısı: kayıt bir adımı gösteriyorsa (is_emri_id) o adımın SmartES bağına bakılır; bağsız adıma CORE kaydı girer. Adımsız
-- (emir düzeyi) kayıt SmartES emrinde reddedilir; kapanış kaydı yalnız emrin son adımı CORE'da sayılıyorsa açılır (emir CORE'da kapanır).
CREATE OR REPLACE FUNCTION uretim_emri_smartes_kayit_kapisi() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  satir jsonb := to_jsonb(NEW);
  deger text := satir ->> TG_ARGV[0];
  adim text := CASE WHEN TG_ARGV[1] = 'adim' THEN satir ->> TG_ARGV[0] ELSE satir ->> 'is_emri_id' END;
  emir int;
  bag bigint;
BEGIN
  IF deger IS NULL OR uretim_emri_smartes_yazari_mi() THEN RETURN NEW; END IF;
  emir := CASE WHEN TG_ARGV[1] = 'adim' THEN (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = deger::int) ELSE deger::int END;
  IF NOT uretim_emri_smartes_kaynakli_mi(emir) THEN RETURN NEW; END IF;
  IF uretim_emri_smartes_telafisi_mi() AND adim IS NOT NULL
     AND ((TG_TABLE_NAME = 'uretim_sayimi' AND satir ->> 'kaynak' = 'telafi') OR TG_TABLE_NAME = 'uretim_emirleri_elle_hareket') THEN
    RETURN NEW;
  END IF;
  IF adim IS NOT NULL THEN
    SELECT smartes_id INTO bag FROM uretim_emirleri_is_emri WHERE id = adim::int AND uretim_emri_id = emir;
    IF FOUND AND bag IS NULL THEN RETURN NEW; END IF;
  ELSIF TG_TABLE_NAME = 'uretim_emirleri_kapanis' AND uretim_emri_son_adimi_core_mu(emir) THEN
    RETURN NEW;
  END IF;
  PERFORM uretim_emri_smartes_reddi('SmartES''ten gelen emre CORE''da üretim kaydı girilmez; kayıt SmartES''ten gelir');
  RETURN NEW;
END
$$;
