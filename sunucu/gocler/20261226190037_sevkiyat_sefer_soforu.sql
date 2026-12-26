-- Araç kendi şoförü, çıkış saati ve yola çıkış anıyla yürür; onaydan sonra yalnız bunlar değişir, araç yola çıkınca şoför ve saat de donar.
ALTER TABLE sevkiyat_plan_araci
  ADD COLUMN sofor_kisi_id int REFERENCES kisi,
  -- Boşsa çıkış saati hesaplanır.
  ADD COLUMN cikis_saati time,
  ADD COLUMN yola_cikis timestamptz,
  ADD COLUMN yola_cikaran_kisi_id int REFERENCES kisi,
  ADD CONSTRAINT sevkiyat_plan_araci_yola_cikis CHECK ((yola_cikis IS NULL) = (yola_cikaran_kisi_id IS NULL)),
  ADD CONSTRAINT sevkiyat_plan_araci_yoldaki_sofor CHECK (yola_cikis IS NULL OR sofor_kisi_id IS NOT NULL);

CREATE OR REPLACE FUNCTION sevkiyat_onayli_plan_degismez() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  hedef int := CASE WHEN TG_OP = 'DELETE' THEN OLD.plan_id ELSE NEW.plan_id END;
  onayli boolean := EXISTS (SELECT 1 FROM sevkiyat_plani WHERE id = hedef AND onaylandi IS NOT NULL);
  eski jsonb := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END;
  yeni jsonb := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END;
  serbest text[];
BEGIN
  IF TG_TABLE_NAME = 'sevkiyat_plan_araci' THEN
    IF NOT onayli AND yeni->>'yola_cikis' IS NOT NULL THEN
      RAISE EXCEPTION 'Araç yalnız onaylı planda yola çıkar' USING ERRCODE = 'check_violation', CONSTRAINT = 'sevkiyat_yola_cikis_onaylida';
    END IF;
    serbest := ARRAY['yola_cikis', 'yola_cikaran_kisi_id']
      || CASE WHEN eski->>'yola_cikis' IS NULL THEN ARRAY['sofor_kisi_id', 'cikis_saati'] ELSE ARRAY[]::text[] END;
  ELSE
    serbest := ARRAY['sonuc', 'sonuc_zamani', 'sonuc_notu'];
    -- Çıkış saati değişince durakların saati de değişir; araç yoldayken onaydaki saatler kalır.
    IF onayli AND NOT EXISTS (SELECT 1 FROM sevkiyat_plan_araci WHERE plan_id = hedef AND arac_id = (coalesce(yeni, eski)->>'arac_id')::int AND yola_cikis IS NOT NULL) THEN
      serbest := serbest || ARRAY['tahmini_varis', 'tahmini_ayrilis'];
    END IF;
  END IF;
  IF onayli AND NOT (TG_OP = 'UPDATE' AND (yeni - serbest) = (eski - serbest)) THEN
    RAISE EXCEPTION 'Onaylı sevkiyat planı değiştirilemez' USING ERRCODE = 'check_violation', CONSTRAINT = 'sevkiyat_onayli_plan_degismez';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

-- Onaylı planda şoför, saat ve yola çıkış değişince yalnız sürüm artar; eski ekrandan gelen komut reddedilsin diye.
CREATE OR REPLACE FUNCTION sevkiyat_onayli_plan_satiri_degismez() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.onaylandi IS NOT NULL AND (TG_OP = 'DELETE' OR NEW.tarih <> OLD.tarih OR NEW.amac <> OLD.amac OR NEW.onaylandi <> OLD.onaylandi) THEN
    RAISE EXCEPTION 'Onaylı sevkiyat planı değiştirilemez' USING ERRCODE = 'check_violation', CONSTRAINT = 'sevkiyat_onayli_plan_satiri_degismez';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
