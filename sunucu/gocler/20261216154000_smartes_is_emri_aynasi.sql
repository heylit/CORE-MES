-- 4531 a: SmartES'teki her iş emri satırının aynası. Anahtar SmartES ID (eski programda numara operasyonlar arasında tekrarlar);
-- satır silinmez, SmartES'te silinen satır "kapandi" ve silindi olur.
CREATE TABLE smartes_is_emri (
  smartes_id bigint PRIMARY KEY CONSTRAINT smartes_is_emri_id CHECK (smartes_id > 0),
  smartes_no text NOT NULL CONSTRAINT smartes_is_emri_no CHECK (btrim(smartes_no) <> '' AND length(smartes_no) <= 200),
  takip_no text CONSTRAINT smartes_is_emri_takip_no CHECK (takip_no IS NULL OR length(takip_no) <= 200),
  stok text CONSTRAINT smartes_is_emri_stok CHECK (stok IS NULL OR length(stok) <= 200),
  operasyon text CONSTRAINT smartes_is_emri_operasyon CHECK (operasyon IS NULL OR length(operasyon) <= 200),
  istasyon text CONSTRAINT smartes_is_emri_istasyon CHECK (istasyon IS NULL OR length(istasyon) <= 200),
  makine text CONSTRAINT smartes_is_emri_makine CHECK (makine IS NULL OR length(makine) <= 200),
  adet numeric CONSTRAINT smartes_is_emri_adet CHECK (adet IS NULL OR adet >= 0),
  uretilen numeric CONSTRAINT smartes_is_emri_uretilen CHECK (uretilen IS NULL OR uretilen >= 0),
  -- Senkron açılmadan önce üretilmiş adet (sayım tabanı, 4531 D3c): açılış anından önce görülen satırda ilk görülen üretilen, sonra 0.
  taban_uretilen numeric NOT NULL DEFAULT 0 CONSTRAINT smartes_is_emri_taban CHECK (taban_uretilen >= 0),
  is_emri_tarihi timestamptz,
  termin timestamptz,
  pasif boolean NOT NULL,
  bitti boolean NOT NULL,
  silindi boolean NOT NULL DEFAULT false,
  smartes_guncelleme timestamptz,
  erp_id text CONSTRAINT smartes_is_emri_erp_id CHECK (erp_id IS NULL OR length(erp_id) <= 200),
  ham jsonb NOT NULL CONSTRAINT smartes_is_emri_ham CHECK (jsonb_typeof(ham) = 'object'),
  durum text NOT NULL CONSTRAINT smartes_is_emri_durum CHECK (durum IN ('core', 'bekliyor', 'alindi', 'kapandi')),
  eksikler text[] NOT NULL DEFAULT '{}',
  -- CORE'un gönderdiği satırın adımı (smartes_giden ile aynı kimlik).
  is_emri_id int CONSTRAINT smartes_is_emri_is_emri_id CHECK (is_emri_id IS NULL OR is_emri_id > 0),
  ilk_okuma timestamptz NOT NULL,
  son_okuma timestamptz NOT NULL,
  CONSTRAINT smartes_is_emri_core_bagli CHECK ((durum = 'core') = (is_emri_id IS NOT NULL)),
  CONSTRAINT smartes_is_emri_silinen_kapali CHECK (NOT silindi OR durum = 'kapandi')
);
CREATE INDEX smartes_is_emri_durum ON smartes_is_emri (durum, smartes_no);
CREATE INDEX smartes_is_emri_adim ON smartes_is_emri (is_emri_id) WHERE is_emri_id IS NOT NULL;

-- Aynanın okuma durumu (tek satır): süren tam okumanın imleci, son tam ve pencere okuması, senkronun açılış anı (ilk tam okumanın
-- bittiği an; bir kez yazılır).
CREATE TABLE smartes_is_emri_okuma (
  tek boolean PRIMARY KEY DEFAULT true CONSTRAINT smartes_is_emri_okuma_tek CHECK (tek),
  tam_imlec timestamptz,
  tam_baslangic timestamptz,
  bos_sayfa int NOT NULL DEFAULT 0 CONSTRAINT smartes_is_emri_okuma_bos CHECK (bos_sayfa >= 0),
  son_tam timestamptz,
  son_pencere timestamptz,
  acilis_ani timestamptz,
  son_hata text CONSTRAINT smartes_is_emri_okuma_hata CHECK (son_hata IS NULL OR length(son_hata) <= 2000),
  CONSTRAINT smartes_is_emri_okuma_imlec CHECK ((tam_imlec IS NULL) = (tam_baslangic IS NULL))
);
CREATE FUNCTION smartes_is_emri_acilis_degismez() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'SmartES senkronunun açılış anı değişmez' USING ERRCODE = 'check_violation', CONSTRAINT = 'smartes_is_emri_okuma_acilis';
END $$;
CREATE TRIGGER smartes_is_emri_okuma_acilis BEFORE UPDATE ON smartes_is_emri_okuma
  FOR EACH ROW WHEN (OLD.acilis_ani IS NOT NULL AND NEW.acilis_ani IS DISTINCT FROM OLD.acilis_ani)
  EXECUTE FUNCTION smartes_is_emri_acilis_degismez();
