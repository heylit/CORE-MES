-- 4850: emrin geldiği yer (acilis_kaynagi, smartes_no) ile onu yöneten sistem ayrılır; SmartES kilidi yönetene bakar. smartes_yonetim boş
-- olan SmartES emri bugünkü gibi SmartES'indir (veri yazılmaz). Yönetim CORE'a geçer, geri dönmez. Silme ve kaynak kilidi gelişe bakmaya
-- devam eder: silinen emrin SmartES satırı sahipsiz kalırdı.
ALTER TABLE uretim_emri
  ADD COLUMN smartes_yonetim text CONSTRAINT uretim_emri_smartes_yonetim CHECK (smartes_yonetim IN ('smartes', 'core')),
  -- SmartES'ten üretim girişi; yalnız CORE yönetimindeki emirde seçilir.
  ADD COLUMN smartes_sayimi text CONSTRAINT uretim_emri_smartes_sayimi CHECK (smartes_sayimi IN ('durdur', 'al')),
  -- Giriş durdurulmuşken yeniden açıldıysa: yalnız bu andan sonra başlamış SmartES kaydı alınır.
  ADD COLUMN smartes_sayim_siniri timestamptz,
  -- SmartES kuyruğunun emirle eşitlendiği an: önceki adet kapanmıştır, yalnız sonraki artış yazılır.
  ADD COLUMN smartes_esitleme_ani timestamptz,
  ADD CONSTRAINT uretim_emri_smartes_yonetim_kaynakla CHECK (
    acilis_kaynagi IS NOT DISTINCT FROM 'smartes' OR (smartes_yonetim IS NULL AND smartes_esitleme_ani IS NULL)),
  ADD CONSTRAINT uretim_emri_smartes_sayimi_yonetimle CHECK ((smartes_yonetim IS NOT DISTINCT FROM 'core') = (smartes_sayimi IS NOT NULL)),
  ADD CONSTRAINT uretim_emri_smartes_sinir_sayimla CHECK (smartes_sayim_siniri IS NULL OR smartes_sayimi IS NOT DISTINCT FROM 'al');

-- "SmartES mi yönetiyor" sorusunun tek tanımı; tetikleyiciler de sorgular da bunu çağırır.
CREATE FUNCTION uretim_emri_smartes_yonetir_mi(kaynak text, yonetim text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT kaynak IS NOT DISTINCT FROM 'smartes' AND yonetim IS DISTINCT FROM 'core'
$$;

-- Kayıt, adım ve aday kapıları bu işlevi çağırır: gövdesi yönetene bakınca hepsi birlikte değişir.
CREATE OR REPLACE FUNCTION uretim_emri_smartes_kaynakli_mi(emir int) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM uretim_emri WHERE id = emir AND uretim_emri_smartes_yonetir_mi(acilis_kaynagi, smartes_yonetim))
$$;

CREATE OR REPLACE FUNCTION uretim_emri_smartes_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.acilis_kaynagi IS DISTINCT FROM OLD.acilis_kaynagi
     AND (OLD.acilis_kaynagi = 'smartes' OR NEW.acilis_kaynagi = 'smartes') THEN
    PERFORM uretim_emri_smartes_reddi('Emrin SmartES kaynağı değiştirilemez');
  END IF;
  IF TG_OP = 'UPDATE' AND ROW(NEW.smartes_yonetim, NEW.smartes_sayimi, NEW.smartes_sayim_siniri, NEW.smartes_esitleme_ani)
       IS DISTINCT FROM ROW(OLD.smartes_yonetim, OLD.smartes_sayimi, OLD.smartes_sayim_siniri, OLD.smartes_esitleme_ani) THEN
    IF OLD.smartes_yonetim = 'core' AND NEW.smartes_yonetim IS DISTINCT FROM 'core' THEN
      PERFORM uretim_emri_smartes_reddi('CORE''a devralınan emir SmartES yönetimine dönmez');
    END IF;
    IF coalesce(current_setting('tmiv2.smartes_devri', true), '') <> 'evet' THEN
      PERFORM uretim_emri_smartes_reddi('Emrin SmartES yönetimi yalnız devralma komutuyla değişir');
    END IF;
  END IF;
  IF uretim_emri_smartes_yazari_mi() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.acilis_kaynagi = 'smartes' THEN
    PERFORM uretim_emri_smartes_reddi('SmartES kaynaklı emir yalnız SmartES senkronunda açılır');
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.smartes_no IS DISTINCT FROM OLD.smartes_no THEN
    PERFORM uretim_emri_smartes_reddi('Emrin SmartES numarası yalnız senkronla yazılır');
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
  -- 4770 D4 telafisi: CORE'dan yazılan adet farkı yalnız sağlam adedi değiştirir.
  IF TG_OP = 'UPDATE' AND uretim_emri_smartes_telafisi_mi()
     AND (to_jsonb(NEW) - ARRAY['surum', 'saglam_adet']) IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY['surum', 'saglam_adet']) THEN
    RETURN NEW;
  END IF;
  -- İptal (durum 'iptal') türeyen alan değildir: SmartES emri CORE'da iptal edilmez.
  -- Yeni değere bakılır: devralma yazımı (yukarıda işaretle denetlendi) emrin kilidini aynı satırda kaldırır.
  IF TG_OP = 'UPDATE' AND uretim_emri_smartes_yonetir_mi(NEW.acilis_kaynagi, NEW.smartes_yonetim)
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
