-- 4429: satın alma siparişi, sipariş grubu ve talep fişinin Logo kayıt numarası dönem tablosundadır; dönem değişince numaralar baştan
-- başlar (4428 ile aynı). Bağ firma ve dönemle ayrılır. Yalnız ekler: yeni sütunlar boş başlar (eski satırın dönemi bilinmiyor), hiçbir
-- satır değişmez, silinmez; tekil dizinler eski satırları (0, 0) sayar, onlar arasında eskisi gibi tekildir.

ALTER TABLE satin_alma_siparis
  ADD COLUMN logo_firma int CONSTRAINT satin_alma_siparis_logo_firma CHECK (logo_firma IS NULL OR logo_firma > 0),
  ADD COLUMN logo_donem int CONSTRAINT satin_alma_siparis_logo_donem CHECK (logo_donem IS NULL OR (logo_donem > 0 AND logo_firma IS NOT NULL));
DROP INDEX satin_alma_siparis_logo_kayit_no_tek;
CREATE UNIQUE INDEX satin_alma_siparis_logo_kayit_no_tek
  ON satin_alma_siparis (COALESCE(logo_firma, 0), COALESCE(logo_donem, 0), logo_kayit_no) WHERE logo_kayit_no IS NOT NULL;

ALTER TABLE satin_alma_siparis_grubu
  ADD COLUMN logo_firma int CONSTRAINT satin_alma_siparis_grubu_logo_firma CHECK (logo_firma IS NULL OR logo_firma > 0),
  ADD COLUMN logo_donem int CONSTRAINT satin_alma_siparis_grubu_logo_donem CHECK (logo_donem IS NULL OR (logo_donem > 0 AND logo_firma IS NOT NULL));
DROP INDEX satin_alma_siparis_grubu_logo_kayit_no_tek;
CREATE UNIQUE INDEX satin_alma_siparis_grubu_logo_kayit_no_tek
  ON satin_alma_siparis_grubu (COALESCE(logo_firma, 0), COALESCE(logo_donem, 0), logo_kayit_no) WHERE logo_kayit_no IS NOT NULL;

ALTER TABLE satin_alma_talep
  ADD COLUMN logo_firma int CONSTRAINT satin_alma_talep_logo_firma CHECK (logo_firma IS NULL OR logo_firma > 0),
  ADD COLUMN logo_donem int CONSTRAINT satin_alma_talep_logo_donem CHECK (logo_donem IS NULL OR (logo_donem > 0 AND logo_firma IS NOT NULL));
DROP INDEX satin_alma_talep_logo_kayit_no_tek;
CREATE UNIQUE INDEX satin_alma_talep_logo_kayit_no_tek
  ON satin_alma_talep (COALESCE(logo_firma, 0), COALESCE(logo_donem, 0), logo_kayit_no) WHERE logo_kayit_no IS NOT NULL;

-- Firma ve dönem de teknik eşitleme sütunudur, planı etkilemez: değişiklik defterine girmez (20261111170000 ile aynı kural).
DROP TRIGGER satin_alma_siparis_degisiklik ON satin_alma_siparis;
CREATE TRIGGER satin_alma_siparis_degisiklik AFTER INSERT OR UPDATE OR DELETE ON satin_alma_siparis
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('talep_id,teklif_id',
    'logo_kayit_no', 'logo_gonderim_durumu', 'logo_gonderim_zamani', 'logo_hata', 'logo_iptal_durumu', 'logo_iptal_hata',
    'logo_guncelleme_durumu', 'logo_guncelleme_hata', 'logo_kaldirilan_satir_refleri', 'logo_kapatma_durumu', 'logo_kapatma_hata',
    'logo_bekletme_istegi', 'logo_bekletme_durumu', 'logo_bekletme_hata', 'logo_firma', 'logo_donem');
