-- 4658 D2: siparişi verilmiş teklif "Düzenlemeye aç" ile değerlendirmeye döner; sipariş satırı (anahtarı talep + teklif) kalkar ki aynı teklife
-- yeni sipariş yazılabilsin. Eski siparişin tam kopyası burada kalır ve Logo'daki kaydın iptali bu satırdan gider. Yalnız ekleyen göç.
CREATE TABLE satin_alma_siparis_iptal_izi (
  -- Eski siparişin kimliği (satin_alma_siparis.id, kimlik sütunu yeniden verilmez): Logo kuyruğu siparişi bu numarayla taşır.
  eski_siparis_id int PRIMARY KEY,
  talep_id uuid NOT NULL CONSTRAINT satin_alma_siparis_iptal_izi_talep REFERENCES satin_alma_talep (id) ON DELETE RESTRICT,
  teklif_id uuid NOT NULL,
  no text,
  siparis_no text NOT NULL DEFAULT '',
  siparis_tarihi date,
  beklenen_teslim date,
  firma_id int,
  tedarikci_adi text NOT NULL DEFAULT '',
  para_birimi char(3) NOT NULL,
  kur numeric,
  iskonto_yuzdesi numeric(6,3),
  kdv_orani numeric(5,2),
  tutar numeric(18,2) NOT NULL,
  degisiklik_no int NOT NULL DEFAULT 0,
  satirlar jsonb NOT NULL CONSTRAINT satin_alma_siparis_iptal_izi_satirlar CHECK (jsonb_typeof(satirlar) = 'array'),
  logo_kayit_no text,
  logo_firma int,
  logo_donem int,
  logo_gonderim_zamani timestamptz,
  logo_kaldirilan_satir_refleri text[] NOT NULL DEFAULT '{}',
  logo_iptal_durumu text CONSTRAINT satin_alma_siparis_iptal_izi_logo_iptal CHECK (logo_iptal_durumu IN ('bekliyor', 'gonderildi', 'hata')),
  logo_iptal_hata text,
  gerekce text NOT NULL CONSTRAINT satin_alma_siparis_iptal_izi_gerekce CHECK (btrim(gerekce) <> '' AND length(gerekce) <= 500),
  kisi_id int NOT NULL CONSTRAINT satin_alma_siparis_iptal_izi_kisi REFERENCES kisi ON DELETE RESTRICT,
  zaman timestamptz NOT NULL DEFAULT now(),
  -- Logo'da kaydı olmayan siparişin iptali gitmez.
  CONSTRAINT satin_alma_siparis_iptal_izi_iptal_kayitli CHECK (logo_iptal_durumu IS NULL OR logo_kayit_no IS NOT NULL),
  CONSTRAINT satin_alma_siparis_iptal_izi_iptal_hata CHECK ((logo_iptal_hata IS NOT NULL) = (logo_iptal_durumu IS NOT DISTINCT FROM 'hata'))
);
CREATE INDEX satin_alma_siparis_iptal_izi_talep ON satin_alma_siparis_iptal_izi (talep_id);
CREATE INDEX satin_alma_siparis_iptal_izi_logo_iptal_kuyrugu ON satin_alma_siparis_iptal_izi (eski_siparis_id) WHERE logo_iptal_durumu IN ('bekliyor', 'hata');

-- İz silinmez; yalnız Logo iptal sonucu yazılır ve gönderimi sürerken kalkan siparişin Logo kaydı (boşken) sonradan gelir.
CREATE TRIGGER satin_alma_siparis_iptal_izi_silinmez BEFORE DELETE ON satin_alma_siparis_iptal_izi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER satin_alma_siparis_iptal_izi_bosaltilmaz BEFORE TRUNCATE ON satin_alma_siparis_iptal_izi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE FUNCTION satin_alma_siparis_iptal_izi_degismez() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  serbest constant text[] := ARRAY['logo_iptal_durumu', 'logo_iptal_hata', 'logo_kayit_no', 'logo_firma', 'logo_donem', 'logo_gonderim_zamani'];
BEGIN
  IF (to_jsonb(OLD) - serbest) IS DISTINCT FROM (to_jsonb(NEW) - serbest)
     OR (OLD.logo_kayit_no IS NOT NULL AND NEW.logo_kayit_no IS DISTINCT FROM OLD.logo_kayit_no) THEN
    RAISE EXCEPTION 'Sipariş iptal izi değişmez (sipariş %)', OLD.no USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER satin_alma_siparis_iptal_izi_degismez BEFORE UPDATE ON satin_alma_siparis_iptal_izi
  FOR EACH ROW EXECUTE FUNCTION satin_alma_siparis_iptal_izi_degismez();
