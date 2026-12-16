-- 4531 D3a: SmartES'ten açılan emir CORE'da salt okunurdur (kaynak SmartES); emir, adımları ve üretim kayıtları yalnız SmartES
-- senkronu yazarken (transaction'a yerel tmiv2.smartes_yazar işareti) değişir. Aynı parçanın iki kanaldan sayılması (terminal, elle,
-- geçmiş giriş ve SmartES) çift sayımdır: kapı veritabanında, uygulama kapısını atlayan yazma da burada durur. İzin listesi: yeni sütun
-- kendiliğinden korunur.
ALTER TABLE uretim_emri
  DROP CONSTRAINT uretim_emri_acilis_kaynagi,
  ADD CONSTRAINT uretim_emri_acilis_kaynagi CHECK (acilis_kaynagi IN ('siparis_onayi', 'smartes')),
  ADD COLUMN smartes_no text CONSTRAINT uretim_emri_smartes_no_bicimi CHECK (smartes_no = btrim(smartes_no) AND smartes_no <> '' AND length(smartes_no) <= 64),
  ADD CONSTRAINT uretim_emri_smartes_no_kaynakla CHECK ((acilis_kaynagi IS NOT DISTINCT FROM 'smartes') = (smartes_no IS NOT NULL));

CREATE INDEX uretim_emri_smartes_no_idx ON uretim_emri (upper(smartes_no)) WHERE smartes_no IS NOT NULL;

-- Adımın SmartES iş emri kimliği (ayna satırı); emir açılırken bir kez yazılır, bir SmartES satırı tek adıma bağlanır.
ALTER TABLE uretim_emirleri_is_emri ADD COLUMN smartes_id bigint CONSTRAINT uretim_emirleri_is_emri_smartes_id_tek UNIQUE;

CREATE FUNCTION uretim_emri_smartes_yazari_mi() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('tmiv2.smartes_yazar', true), '') = 'evet'
$$;

CREATE FUNCTION uretim_emri_smartes_kaynakli_mi(emir int) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM uretim_emri WHERE id = emir AND acilis_kaynagi = 'smartes')
$$;

CREATE FUNCTION uretim_emri_smartes_reddi(ileti text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%', ileti USING ERRCODE = '23514', CONSTRAINT = 'uretim_emri_smartes_salt_okunur';
END
$$;

-- Emir: kaynak hiç değişmez; SmartES emri yalnız işaretle açılır; işaretsiz yazmada yalnız sürüm ve arşiv değişebilir, silinmez.
-- Bölme, birleştirme, telafi ve besleme SmartES emrini gösteren yeni bağ kuramaz.
CREATE FUNCTION uretim_emri_smartes_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF TG_OP <> 'INSERT' AND OLD.acilis_kaynagi = 'smartes'
     AND (TG_OP = 'DELETE' OR (to_jsonb(NEW) - ARRAY['surum', 'arsiv']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['surum', 'arsiv'])) THEN
    PERFORM uretim_emri_smartes_reddi('SmartES''ten gelen emir CORE''da değiştirilemez');
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;

CREATE TRIGGER uretim_emri_smartes_kilidi BEFORE INSERT OR UPDATE OR DELETE ON uretim_emri
  FOR EACH ROW EXECUTE FUNCTION uretim_emri_smartes_kilidi();

-- Adım: SmartES emrine adım eklenmez, silinmez, yalnız sürüm değişir (senkron dışında); SmartES bağı her emirde yalnız senkronla;
-- adım SmartES emrine ya da ondan taşınmaz.
CREATE FUNCTION uretim_emirleri_is_emri_smartes_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF uretim_emri_smartes_yazari_mi() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF (TG_OP = 'INSERT' AND NEW.smartes_id IS NOT NULL) OR (TG_OP = 'UPDATE' AND NEW.smartes_id IS DISTINCT FROM OLD.smartes_id) THEN
    PERFORM uretim_emri_smartes_reddi('Adımın SmartES bağı yalnız senkronla yazılır');
  END IF;
  IF ((TG_OP <> 'DELETE' AND uretim_emri_smartes_kaynakli_mi(NEW.uretim_emri_id))
      OR (TG_OP <> 'INSERT' AND uretim_emri_smartes_kaynakli_mi(OLD.uretim_emri_id)))
     AND (TG_OP <> 'UPDATE' OR (to_jsonb(NEW) - 'surum') IS DISTINCT FROM (to_jsonb(OLD) - 'surum')) THEN
    PERFORM uretim_emri_smartes_reddi('SmartES''ten gelen emrin adımı CORE''da değiştirilemez');
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;

CREATE TRIGGER uretim_emirleri_is_emri_smartes_kilidi BEFORE INSERT OR UPDATE OR DELETE ON uretim_emirleri_is_emri
  FOR EACH ROW EXECUTE FUNCTION uretim_emirleri_is_emri_smartes_kilidi();

-- Üretim kaydı kapısı: SmartES emrine terminal, elle hareket, geçmiş giriş, hatalı parça, katılım, fason ve öteki iş kaydı
-- yalnız senkronla eklenir. Ret kaydı kapıda değildir: SmartES emrine gelen reddin kendisi de deftere yazılmalıdır.
-- Argüman 1 sütun adı, argüman 2 'emir' ya da 'adim' (adımdan emre çıkılır).
CREATE FUNCTION uretim_emri_smartes_kayit_kapisi() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  deger text := to_jsonb(NEW) ->> TG_ARGV[0];
  emir int;
BEGIN
  IF deger IS NULL OR uretim_emri_smartes_yazari_mi() THEN RETURN NEW; END IF;
  emir := CASE WHEN TG_ARGV[1] = 'adim' THEN (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = deger::int) ELSE deger::int END;
  IF uretim_emri_smartes_kaynakli_mi(emir) THEN
    PERFORM uretim_emri_smartes_reddi('SmartES''ten gelen emre CORE''da üretim kaydı girilmez; kayıt SmartES''ten gelir');
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER uretim_kaydi_smartes_kapisi BEFORE INSERT ON uretim_kaydi
  FOR EACH ROW EXECUTE FUNCTION uretim_emri_smartes_kayit_kapisi('emir_id', 'emir');
CREATE TRIGGER uretim_emirleri_elle_hareket_smartes_kapisi BEFORE INSERT ON uretim_emirleri_elle_hareket
  FOR EACH ROW EXECUTE FUNCTION uretim_emri_smartes_kayit_kapisi('uretim_emri_id', 'emir');
CREATE TRIGGER uretim_emirleri_gecmis_giris_smartes_kapisi BEFORE INSERT ON uretim_emirleri_gecmis_giris
  FOR EACH ROW EXECUTE FUNCTION uretim_emri_smartes_kayit_kapisi('uretim_emri_id', 'emir');
CREATE TRIGGER uretim_emirleri_hatali_kaydi_smartes_kapisi BEFORE INSERT ON uretim_emirleri_hatali_kaydi
  FOR EACH ROW EXECUTE FUNCTION uretim_emri_smartes_kayit_kapisi('uretim_emri_id', 'emir');
CREATE TRIGGER uretim_emirleri_katilim_smartes_kapisi BEFORE INSERT ON uretim_emirleri_katilim
  FOR EACH ROW EXECUTE FUNCTION uretim_emri_smartes_kayit_kapisi('emir_id', 'emir');
CREATE TRIGGER uretim_emirleri_makine_kullanimi_smartes_kapisi BEFORE INSERT ON uretim_emirleri_makine_kullanimi
  FOR EACH ROW EXECUTE FUNCTION uretim_emri_smartes_kayit_kapisi('emir_id', 'emir');
CREATE TRIGGER uretim_emirleri_fason_hareketi_smartes_kapisi BEFORE INSERT ON uretim_emirleri_fason_hareketi
  FOR EACH ROW EXECUTE FUNCTION uretim_emri_smartes_kayit_kapisi('is_emri_id', 'adim');
CREATE TRIGGER uretim_emirleri_sira_disi_baslatma_smartes_kapisi BEFORE INSERT ON uretim_emirleri_sira_disi_baslatma
  FOR EACH ROW EXECUTE FUNCTION uretim_emri_smartes_kayit_kapisi('uretim_emri_id', 'emir');
CREATE TRIGGER uretim_emirleri_adet_degisimi_smartes_kapisi BEFORE INSERT ON uretim_emirleri_adet_degisimi
  FOR EACH ROW EXECUTE FUNCTION uretim_emri_smartes_kayit_kapisi('uretim_emri_id', 'emir');
CREATE TRIGGER uretim_emirleri_kapanis_smartes_kapisi BEFORE INSERT ON uretim_emirleri_kapanis
  FOR EACH ROW EXECUTE FUNCTION uretim_emri_smartes_kayit_kapisi('uretim_emri_id', 'emir');
-- Sayım ve duruş defteri de kapıdadır: bugün her yol uygulama kapısından geçse de yeni bir yol SmartES sayımının üstüne
-- CORE sayımı ekleyemesin (çift sayım). Kalite kararı da bu kapıya takılır; SmartES sayımına karar yolu senkronla açılır.
CREATE TRIGGER uretim_sayimi_smartes_kapisi BEFORE INSERT ON uretim_sayimi
  FOR EACH ROW EXECUTE FUNCTION uretim_emri_smartes_kayit_kapisi('emir_id', 'emir');
CREATE TRIGGER uretim_olayi_smartes_kapisi BEFORE INSERT ON uretim_olayi
  FOR EACH ROW EXECUTE FUNCTION uretim_emri_smartes_kayit_kapisi('emir_id', 'emir');
