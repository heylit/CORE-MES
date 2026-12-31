-- 5682: kalite operasyonunun parçası kontrol lotlarına bölünür; her lot ayrı sayılır ve ayrı karar alır. Lot numarası 1001'den başlar ve
-- operasyonda yeniden kullanılmaz (kapanan satır durur): terminal paketinin numarası plandaki payınkiyle aynı yerdedir, bağlantısı kesik
-- terminalin eski paketi yeni lota yazılmasın. Hatalı parça lotunu taşır; aynı makinede ve kişide birden çok lot olduğundan lot onlardan bulunamaz.
CREATE TABLE uretim_emirleri_kontrol_lotu (
  is_emri_id int NOT NULL CONSTRAINT uretim_emirleri_kontrol_lotu_adim REFERENCES uretim_emirleri_is_emri (id) ON DELETE CASCADE,
  lot_no int NOT NULL CONSTRAINT uretim_emirleri_kontrol_lotu_no CHECK (lot_no BETWEEN 1001 AND 9999),
  adet int NOT NULL,
  acan_id int NOT NULL CONSTRAINT uretim_emirleri_kontrol_lotu_acan REFERENCES kisi (id),
  acildi timestamptz NOT NULL DEFAULT now(),
  kapandi timestamptz,
  CONSTRAINT uretim_emirleri_kontrol_lotu_pk PRIMARY KEY (is_emri_id, lot_no),
  CONSTRAINT uretim_emirleri_kontrol_lotu_adet CHECK (adet > 0 OR (adet = 0 AND kapandi IS NOT NULL))
);
CREATE INDEX uretim_emirleri_kontrol_lotu_acan_idx ON uretim_emirleri_kontrol_lotu (acan_id);

ALTER TABLE uretim_emirleri_hatali_kaydi
  ADD COLUMN kontrol_lotu_no int,
  ADD CONSTRAINT uretim_emirleri_hatali_kaydi_kontrol_lotu FOREIGN KEY (is_emri_id, kontrol_lotu_no)
    REFERENCES uretim_emirleri_kontrol_lotu (is_emri_id, lot_no);
CREATE INDEX uretim_emirleri_hatali_kaydi_kontrol_lotu_idx ON uretim_emirleri_hatali_kaydi (is_emri_id, kontrol_lotu_no) WHERE kontrol_lotu_no IS NOT NULL;

CREATE OR REPLACE FUNCTION uretim_emirleri_hatali_kaydi_karar_bir_kez() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi satırı silinmez' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.kontrol_lotu_no IS DISTINCT FROM OLD.kontrol_lotu_no THEN
    RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi: parçanın kontrol lotu değişmez' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.iptal_zamani IS NOT NULL THEN
    RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi: iptal edilen satır değişmez' USING ERRCODE = 'P0001';
  END IF;
  -- Bölme: kararsız ve iptalsiz satırda yalnız adet azalır, ilk adet bir kez yazılır. Sayılmayan pay (4988) kalan adede sığan kadardır; boş pay
  -- boş kalır (LEAST boşu atlar, ayrıca bakılır). Artanı ayrılan satır taşır.
  IF NEW.adet IS DISTINCT FROM OLD.adet THEN
    IF NEW.adet > OLD.adet OR NEW.ilk_adet IS DISTINCT FROM COALESCE(OLD.ilk_adet, OLD.adet)
       OR OLD.karar IS NOT NULL OR NEW.karar IS NOT NULL OR NEW.iptal_zamani IS NOT NULL
       OR NEW.sayilmayan_adet IS DISTINCT FROM (CASE WHEN OLD.sayilmayan_adet IS NOT NULL THEN LEAST(OLD.sayilmayan_adet, NEW.adet) END)
       OR (OLD.id, OLD.uretim_emri_id, OLD.is_emri_id, OLD.hedef_emir_id, OLD.kalite_is_emri_id, OLD.rework_is_emri_id, OLD.tekrar_is_emri_id,
           OLD.hurda_nedeni_id, OLD.aciklama, OLD.sayilmayan_nedeni, OLD.kisi_id, OLD.zaman, OLD.makine_id, OLD.karar_kisi_id, OLD.karar_zamani, OLD.karar_notu, OLD.ncr_kimlik,
           OLD.iptal_kisi_id, OLD.bolunen_kayit_id)
          IS DISTINCT FROM
          (NEW.id, NEW.uretim_emri_id, NEW.is_emri_id, NEW.hedef_emir_id, NEW.kalite_is_emri_id, NEW.rework_is_emri_id, NEW.tekrar_is_emri_id,
           NEW.hurda_nedeni_id, NEW.aciklama, NEW.sayilmayan_nedeni, NEW.kisi_id, NEW.zaman, NEW.makine_id, NEW.karar_kisi_id, NEW.karar_zamani, NEW.karar_notu, NEW.ncr_kimlik,
           NEW.iptal_kisi_id, NEW.bolunen_kayit_id) THEN
      RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi: adet yalnız kararsız satırda bölünerek azalır' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF (OLD.ilk_adet, OLD.bolunen_kayit_id) IS DISTINCT FROM (NEW.ilk_adet, NEW.bolunen_kayit_id) THEN
    RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi: bölünme bağı değişmez' USING ERRCODE = 'P0001';
  END IF;
  -- İptal: kararsız satırda yalnız iptal sütunları yazılır.
  IF NEW.iptal_zamani IS NOT NULL THEN
    IF OLD.karar IS NOT NULL OR NEW.karar IS NOT NULL
       OR (OLD.id, OLD.uretim_emri_id, OLD.is_emri_id, OLD.hedef_emir_id, OLD.kalite_is_emri_id, OLD.rework_is_emri_id, OLD.tekrar_is_emri_id,
           OLD.hurda_nedeni_id, OLD.adet, OLD.aciklama, OLD.sayilmayan_adet, OLD.sayilmayan_nedeni, OLD.ilk_adet, OLD.bolunen_kayit_id, OLD.kisi_id, OLD.zaman, OLD.makine_id, OLD.karar_kisi_id, OLD.karar_zamani, OLD.karar_notu, OLD.ncr_kimlik)
          IS DISTINCT FROM
          (NEW.id, NEW.uretim_emri_id, NEW.is_emri_id, NEW.hedef_emir_id, NEW.kalite_is_emri_id, NEW.rework_is_emri_id, NEW.tekrar_is_emri_id,
           NEW.hurda_nedeni_id, NEW.adet, NEW.aciklama, NEW.sayilmayan_adet, NEW.sayilmayan_nedeni, NEW.ilk_adet, NEW.bolunen_kayit_id, NEW.kisi_id, NEW.zaman, NEW.makine_id, NEW.karar_kisi_id, NEW.karar_zamani, NEW.karar_notu, NEW.ncr_kimlik) THEN
      RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi: yalnız kararsız satır bir kez iptal edilir' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.karar IS NOT NULL OR NEW.karar IS NULL
     OR (OLD.id, OLD.uretim_emri_id, OLD.is_emri_id, OLD.hedef_emir_id, OLD.kalite_is_emri_id, OLD.hurda_nedeni_id,
         OLD.adet, OLD.aciklama, OLD.sayilmayan_adet, OLD.sayilmayan_nedeni, OLD.ilk_adet, OLD.bolunen_kayit_id, OLD.kisi_id, OLD.zaman, OLD.makine_id)
        IS DISTINCT FROM
        (NEW.id, NEW.uretim_emri_id, NEW.is_emri_id, NEW.hedef_emir_id, NEW.kalite_is_emri_id, NEW.hurda_nedeni_id,
         NEW.adet, NEW.aciklama, NEW.sayilmayan_adet, NEW.sayilmayan_nedeni, NEW.ilk_adet, NEW.bolunen_kayit_id, NEW.kisi_id, NEW.zaman, NEW.makine_id)
     OR ((NEW.rework_is_emri_id, NEW.tekrar_is_emri_id) IS DISTINCT FROM (OLD.rework_is_emri_id, OLD.tekrar_is_emri_id) AND NEW.karar = 'rework') THEN
    RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi: yalnız kararsız satıra bir kez karar yazılır' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
