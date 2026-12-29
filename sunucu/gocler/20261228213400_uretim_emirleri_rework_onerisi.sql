-- 5453: kalitenin rework kararı planlama onayına kadar öneridir; karar hatalı kayda ancak onayda yazılır. Yalnız ekleme: tek yeni tablo.
CREATE TABLE uretim_emirleri_rework_onerisi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hatali_kaydi_id int NOT NULL CONSTRAINT uretim_emirleri_rework_onerisi_kayit REFERENCES uretim_emirleri_hatali_kaydi (id),
  -- Onayda önerenin adına yazılacak karar ve uygunsuzluk kaydı.
  ciddiyet text NOT NULL CONSTRAINT uretim_emirleri_rework_onerisi_ciddiyet CHECK (ciddiyet IN ('Minör', 'Majör', 'Kritik')),
  karar_notu text CONSTRAINT uretim_emirleri_rework_onerisi_not CHECK (karar_notu IS NULL OR (btrim(karar_notu) <> '' AND char_length(karar_notu) <= 500)),
  ncr_kimlik text NOT NULL CONSTRAINT uretim_emirleri_rework_onerisi_ncr CHECK (btrim(ncr_kimlik) <> ''),
  ncr_no text,
  -- Kurul imzası Geç kipindeyse karar uygulanınca açılır.
  kurul_sonra boolean NOT NULL DEFAULT false,
  -- Kalitenin önerdiği iş; boş alanı planlama doldurur.
  sartname_id int CONSTRAINT uretim_emirleri_rework_onerisi_sartname REFERENCES rota_islem_sartnamesi (id),
  operasyon_tipi_id int CONSTRAINT uretim_emirleri_rework_onerisi_operasyon REFERENCES istasyonlar_operasyon_tipi (id),
  aciklama text CONSTRAINT uretim_emirleri_rework_onerisi_aciklama CHECK (aciklama IS NULL OR (btrim(aciklama) <> '' AND char_length(aciklama) <= 300)),
  oneren_kisi_id int NOT NULL REFERENCES kisi,
  onerildi timestamptz NOT NULL DEFAULT now(),
  -- Planlamanın önüne düştüğü an; kurul imzaları sürerken boştur.
  onaya_dustu timestamptz,
  surum int NOT NULL DEFAULT 1,
  durum text NOT NULL CONSTRAINT uretim_emirleri_rework_onerisi_durum CHECK (durum IN ('imzada', 'bekliyor', 'acildi', 'geri_verildi', 'geri_cekildi', 'dustu')),
  kapandi timestamptz,
  kapatan_kisi_id int REFERENCES kisi,
  kapanis_nedeni text,
  CONSTRAINT uretim_emirleri_rework_onerisi_kapanis CHECK (
    CASE WHEN durum IN ('imzada', 'bekliyor') THEN num_nonnulls(kapandi, kapatan_kisi_id, kapanis_nedeni) = 0
         ELSE kapandi IS NOT NULL AND kapatan_kisi_id IS NOT NULL
              AND (durum NOT IN ('geri_verildi', 'dustu') OR btrim(kapanis_nedeni) <> '') IS TRUE
              AND (kapanis_nedeni IS NULL OR char_length(kapanis_nedeni) <= 500) END
  ),
  CONSTRAINT uretim_emirleri_rework_onerisi_onaya_dusme CHECK (CASE durum WHEN 'imzada' THEN onaya_dustu IS NULL WHEN 'bekliyor' THEN onaya_dustu IS NOT NULL WHEN 'acildi' THEN onaya_dustu IS NOT NULL ELSE true END)
);
CREATE UNIQUE INDEX uretim_emirleri_rework_onerisi_bekleyen_tek ON uretim_emirleri_rework_onerisi (hatali_kaydi_id) WHERE durum IN ('imzada', 'bekliyor');
CREATE INDEX uretim_emirleri_rework_onerisi_kayit_idx ON uretim_emirleri_rework_onerisi (hatali_kaydi_id, id);

-- Öneri yalnız ileri gider: kurul imzası, planlama onayı, kapanış. Beklerken önerilen iş yeni sürümle değişir; kapanan öneri ve onun kararı değişmez.
CREATE FUNCTION uretim_emirleri_rework_onerisi_ileri() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'uretim_emirleri_rework_onerisi satırı silinmez' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.durum NOT IN ('imzada', 'bekliyor') OR (OLD.durum = 'bekliyor' AND NEW.durum = 'imzada') OR (OLD.durum = 'imzada' AND NEW.durum = 'acildi') THEN
    RAISE EXCEPTION 'uretim_emirleri_rework_onerisi: öneri geri gitmez, kapanan öneri değişmez' USING ERRCODE = 'P0001';
  END IF;
  IF (OLD.id, OLD.hatali_kaydi_id, OLD.ciddiyet, OLD.karar_notu, OLD.ncr_kimlik, OLD.ncr_no, OLD.kurul_sonra, OLD.oneren_kisi_id, OLD.onerildi)
     IS DISTINCT FROM (NEW.id, NEW.hatali_kaydi_id, NEW.ciddiyet, NEW.karar_notu, NEW.ncr_kimlik, NEW.ncr_no, NEW.kurul_sonra, NEW.oneren_kisi_id, NEW.onerildi) THEN
    RAISE EXCEPTION 'uretim_emirleri_rework_onerisi: önerilen karar değişmez' USING ERRCODE = 'P0001';
  END IF;
  IF (OLD.sartname_id, OLD.operasyon_tipi_id, OLD.aciklama) IS DISTINCT FROM (NEW.sartname_id, NEW.operasyon_tipi_id, NEW.aciklama) AND NEW.surum <= OLD.surum THEN
    RAISE EXCEPTION 'uretim_emirleri_rework_onerisi: değişen önerinin sürümü artar' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER uretim_emirleri_rework_onerisi_ileri BEFORE UPDATE OR DELETE ON uretim_emirleri_rework_onerisi
  FOR EACH ROW EXECUTE FUNCTION uretim_emirleri_rework_onerisi_ileri();
CREATE TRIGGER uretim_emirleri_rework_onerisi_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_rework_onerisi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
