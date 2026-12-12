-- 4410: fasona fazla yazılmış gidiş silinmeden düzeltilir; fark kadar eksi adetli ters gidiş satırı, düzelttiği gidişe ve nedene bağlı yazılır.
-- Yalnız sütun ekler ve kısıtı ters satır için genişletir: var olan satırlar değişmez, hepsi yeni kısıtlara uyar.
ALTER TABLE uretim_emirleri_fason_hareketi
  ADD COLUMN ters_hareket_id int CONSTRAINT uretim_emirleri_fason_hareketi_ters REFERENCES uretim_emirleri_fason_hareketi,
  ADD COLUMN gerekce text;

ALTER TABLE uretim_emirleri_fason_hareketi
  DROP CONSTRAINT uretim_emirleri_fason_hareketi_adet,
  ADD CONSTRAINT uretim_emirleri_fason_hareketi_adet CHECK (
    adet >= 0 OR (ters_hareket_id IS NOT NULL AND adet < 0 AND hurda_adet IS NULL AND yon = 'gidis' AND gerekce IS NOT NULL AND die_id IS NULL)),
  DROP CONSTRAINT uretim_emirleri_fason_hareketi_bos_degil,
  ADD CONSTRAINT uretim_emirleri_fason_hareketi_bos_degil CHECK (
    CASE WHEN ters_hareket_id IS NULL THEN adet + COALESCE(hurda_adet, 0) > 0 ELSE adet < 0 END),
  -- Ters satır yalnız iş emrinin gidişini düzeltir, nedeni yazılıdır; dış işlem emri gidişi ve dönüş buradan düzeltilmez.
  ADD CONSTRAINT uretim_emirleri_fason_hareketi_ters_gidis CHECK (
    ters_hareket_id IS NULL OR (yon = 'gidis' AND die_id IS NULL AND is_emri_id IS NOT NULL AND gerekce IS NOT NULL AND char_length(btrim(gerekce)) BETWEEN 3 AND 200)),
  ADD CONSTRAINT uretim_emirleri_fason_hareketi_gerekce_terste CHECK (gerekce IS NULL OR ters_hareket_id IS NOT NULL);

CREATE INDEX uretim_emirleri_fason_hareketi_ters_idx ON uretim_emirleri_fason_hareketi (ters_hareket_id) WHERE ters_hareket_id IS NOT NULL;
