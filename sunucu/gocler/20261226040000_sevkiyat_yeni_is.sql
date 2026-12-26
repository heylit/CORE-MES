-- Araç işi siparişe ve kayıtlı firmaya bağlı kalmasın: siparişsiz malzeme alma, evrak ve araç bakımı ile kayıtsız adres. Yeni üç tür
-- depoya hiç düşmez; adres haritada işaretlenince nokta_id dolar ve iş araca verilebilir.
ALTER TABLE sevkiyat_bekleyen
  ADD COLUMN yer_metni text CONSTRAINT sevkiyat_bekleyen_yer_metni CHECK (btrim(yer_metni) <> ''),
  ADD COLUMN nokta_id int CONSTRAINT sevkiyat_bekleyen_nokta REFERENCES sevkiyat_noktasi (id),
  ADD CONSTRAINT sevkiyat_bekleyen_yer_ellede CHECK (yer_metni IS NULL OR (kaynak = 'elle' AND firma_id IS NULL)),
  ADD CONSTRAINT sevkiyat_bekleyen_nokta_yerde CHECK (nokta_id IS NULL OR yer_metni IS NOT NULL),
  DROP CONSTRAINT sevkiyat_bekleyen_elle_turu,
  ADD CONSTRAINT sevkiyat_bekleyen_elle_turu CHECK (elle_turu IN ('numune', 'tamir', 'kalibrasyon', 'iade', 'diger', 'fason', 'malzeme', 'evrak', 'arac')),
  ADD CONSTRAINT sevkiyat_bekleyen_deposuz CHECK (CASE WHEN elle_turu IN ('malzeme', 'evrak', 'arac')
    THEN tasima IS DISTINCT FROM 'firma' AND gidis_bekleyen_id IS NULL AND depo_zamani IS NULL AND kabul_adet IS NULL ELSE true END),
  DROP CONSTRAINT sevkiyat_bekleyen_kaynak_alanlari,
  ADD CONSTRAINT sevkiyat_bekleyen_kaynak_alanlari CHECK (
    (kaynak = 'urun' AND uretim_emri_id IS NOT NULL AND fason_hareket_id IS NULL AND talep_id IS NULL)
    OR (kaynak = 'fason' AND uretim_emri_id IS NOT NULL AND (fason_hareket_id IS NOT NULL OR is_emri_id IS NOT NULL) AND talep_id IS NULL AND firma_id IS NOT NULL)
    OR (kaynak = 'fason-donus' AND uretim_emri_id IS NOT NULL AND is_emri_id IS NOT NULL AND gidis_bekleyen_id IS NOT NULL AND fason_hareket_id IS NULL AND talep_id IS NULL AND firma_id IS NOT NULL)
    OR (kaynak = 'alim' AND talep_id IS NOT NULL AND (uretim_emri_id IS NULL OR is_emri_id IS NOT NULL) AND fason_hareket_id IS NULL)
    OR (kaynak = 'elle' AND (firma_id IS NOT NULL OR yer_metni IS NOT NULL) AND aciklama IS NOT NULL AND uretim_emri_id IS NULL AND fason_hareket_id IS NULL AND talep_id IS NULL)
    OR (kaynak = 'siparis' AND satis_siparis_satiri_id IS NOT NULL AND firma_id IS NOT NULL AND malzeme_no IS NOT NULL AND adet IS NOT NULL
      AND uretim_emri_id IS NULL AND fason_hareket_id IS NULL AND talep_id IS NULL)
  );
