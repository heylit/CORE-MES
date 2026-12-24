-- 4877: hatalı partinin bir kısmına ayrı karar verilir. Ayrılan adet kendi satırını alır ve bolunen_kayit_id ile geldiği kaydı gösterir;
-- eski satırın adedi o kadar azalır, ilk adedi ilk_adet'te kalır. Yalnız ekleme: var olan satırlar yazılmaz, ilk_adet bölünmemiş kayıtta boştur.
ALTER TABLE uretim_emirleri_hatali_kaydi
  ADD COLUMN bolunen_kayit_id int REFERENCES uretim_emirleri_hatali_kaydi,
  ADD COLUMN ilk_adet int,
  ADD CONSTRAINT uretim_emirleri_hatali_kaydi_ilk_adet CHECK (ilk_adet IS NULL OR (ilk_adet > adet AND bolunen_kayit_id IS NULL)),
  ADD CONSTRAINT uretim_emirleri_hatali_kaydi_bolunen_kendisi CHECK (bolunen_kayit_id <> id);
CREATE INDEX uretim_emirleri_hatali_kaydi_bolunen_idx ON uretim_emirleri_hatali_kaydi (bolunen_kayit_id);

CREATE OR REPLACE FUNCTION uretim_emirleri_hatali_kaydi_karar_bir_kez() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi satırı silinmez' USING ERRCODE = 'P0001';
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

-- Ayrılan parça kaybolmaz ve çoğalmaz: bir kaydın ilk adedi, bugünkü adedi ile ondan ayrılanların toplamıdır. İşlem sonunda bakılır, çünkü
-- ayrılan satır ile azalan satır ayrı komutlarda yazılır.
CREATE FUNCTION uretim_emirleri_hatali_kaydi_bolme_toplami() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  kok int := COALESCE(NEW.bolunen_kayit_id, NEW.id);
BEGIN
  IF EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi k
              WHERE k.id = kok AND (k.bolunen_kayit_id IS NOT NULL OR COALESCE(k.ilk_adet, k.adet) <> k.adet
                + COALESCE((SELECT sum(a.adet) FROM uretim_emirleri_hatali_kaydi a WHERE a.bolunen_kayit_id = k.id), 0))) THEN
    RAISE EXCEPTION 'uretim_emirleri_hatali_kaydi: bölünen adetlerin toplamı ilk adede eşit değil' USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER uretim_emirleri_hatali_kaydi_bolme_toplami
  AFTER INSERT OR UPDATE OF adet ON uretim_emirleri_hatali_kaydi DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION uretim_emirleri_hatali_kaydi_bolme_toplami();
