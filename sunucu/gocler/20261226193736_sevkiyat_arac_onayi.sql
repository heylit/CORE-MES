-- Onay gün yerine araç başına verilir ki bir aracın işi öteki araçları kilitlemesin; aynı araç aynı gün ikinci sefere çıkabilir.
-- Yalnız planın onayı dolu olan eski günler olduğu gibi kalır ve bütün araçları onaylı sayılır.
ALTER TABLE sevkiyat_plan_duragi
  DROP CONSTRAINT sevkiyat_plan_duragi_plan_id_arac_id_fkey,
  DROP CONSTRAINT sevkiyat_plan_duragi_pkey,
  DROP CONSTRAINT sevkiyat_plan_duragi_tek_uc,
  ADD COLUMN sefer_no int NOT NULL DEFAULT 1,
  ADD CONSTRAINT sevkiyat_plan_duragi_pkey PRIMARY KEY (plan_id, arac_id, sefer_no, sira);

ALTER TABLE sevkiyat_plan_araci
  DROP CONSTRAINT sevkiyat_plan_araci_pkey,
  ADD COLUMN sefer_no int NOT NULL DEFAULT 1,
  ADD COLUMN onaylandi timestamptz,
  ADD COLUMN onaylayan_kisi_id int REFERENCES kisi,
  ADD CONSTRAINT sevkiyat_plan_araci_pkey PRIMARY KEY (plan_id, arac_id, sefer_no),
  ADD CONSTRAINT sevkiyat_plan_araci_sefer_no CHECK (sefer_no >= 1),
  ADD CONSTRAINT sevkiyat_plan_araci_onayli_sofor CHECK (onaylandi IS NULL OR sofor_kisi_id IS NOT NULL),
  ADD CONSTRAINT sevkiyat_plan_araci_onaylayan CHECK (onaylandi IS NOT NULL OR onaylayan_kisi_id IS NULL);

ALTER TABLE sevkiyat_plan_duragi
  ADD CONSTRAINT sevkiyat_plan_duragi_arac FOREIGN KEY (plan_id, arac_id, sefer_no) REFERENCES sevkiyat_plan_araci ON DELETE CASCADE;
-- İşin her ucu planda en çok bir kez yer alır; yapılamayan iş aynı gün başka araca verilebilir, eski durağı geçmişte kalır.
CREATE UNIQUE INDEX sevkiyat_plan_duragi_tek_uc ON sevkiyat_plan_duragi (plan_id, is_id, alis) WHERE sonuc IS DISTINCT FROM 'yapilamadi';

CREATE OR REPLACE FUNCTION sevkiyat_onayli_plan_degismez() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  eski jsonb := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END;
  yeni jsonb := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END;
  satir jsonb := coalesce(yeni, eski);
  gun_onayli boolean := EXISTS (SELECT 1 FROM sevkiyat_plani WHERE id = (satir->>'plan_id')::int AND onaylandi IS NOT NULL);
  arac record;
  onayli boolean;
  serbest text[];
BEGIN
  IF TG_TABLE_NAME = 'sevkiyat_plan_araci' THEN
    onayli := gun_onayli OR eski->>'onaylandi' IS NOT NULL;
    IF yeni->>'yola_cikis' IS NOT NULL AND NOT (gun_onayli OR yeni->>'onaylandi' IS NOT NULL) THEN
      RAISE EXCEPTION 'Yalnız onaylı araç yola çıkar' USING ERRCODE = 'check_violation', CONSTRAINT = 'sevkiyat_yola_cikis_onaylida';
    END IF;
    serbest := ARRAY['yola_cikis', 'yola_cikaran_kisi_id']
      || CASE WHEN eski->>'yola_cikis' IS NULL THEN ARRAY['sofor_kisi_id', 'cikis_saati'] ELSE ARRAY[]::text[] END
      -- Onay kaldırılır ama anı değişmez.
      || CASE WHEN yeni->>'onaylandi' IS NULL THEN ARRAY['onaylandi', 'onaylayan_kisi_id'] ELSE ARRAY[]::text[] END;
  ELSE
    -- Durak yalnız kendi aracının onayına bakar; başka araca taşınan satırda iki araç da onaysız olmalı.
    SELECT coalesce(bool_or(a.onaylandi IS NOT NULL), false) AS onayli, coalesce(bool_or(a.yola_cikis IS NOT NULL), false) AS yolda INTO arac
      FROM sevkiyat_plan_araci a
     WHERE (a.plan_id, a.arac_id, a.sefer_no) IN (
       SELECT (x->>'plan_id')::int, (x->>'arac_id')::int, (x->>'sefer_no')::int FROM unnest(ARRAY[eski, yeni]) AS x WHERE x IS NOT NULL);
    onayli := gun_onayli OR arac.onayli;
    serbest := ARRAY['sonuc', 'sonuc_zamani', 'sonuc_notu'];
    -- Çıkış saati değişince durakların saati de değişir; araç yoldayken onaydaki saatler kalır.
    IF onayli AND NOT arac.yolda THEN serbest := serbest || ARRAY['tahmini_varis', 'tahmini_ayrilis']; END IF;
  END IF;
  IF onayli AND NOT (TG_OP = 'UPDATE' AND (yeni - serbest) = (eski - serbest)) THEN
    RAISE EXCEPTION 'Onaylı sevkiyat planı değiştirilemez' USING ERRCODE = 'check_violation', CONSTRAINT = 'sevkiyat_onayli_plan_degismez';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
