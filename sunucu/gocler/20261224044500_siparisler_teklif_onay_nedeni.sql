-- 4935 (SIP-5 a): teklif sürümü iskontodan başka, önceki fiyata göre indirim ve tutar sınırı yüzünden de onay bekler. Neden, sürüm verilirken bir kez
-- yazılır: sınır ya da kur sonradan değişince verilmiş sürümün durumu değişmez. Satırı olmayan sürüm yalnız iskontosuyla okunur; eski kayıt doldurulmaz.
CREATE TABLE siparisler_teklif_onay_nedeni (
  surum_id int PRIMARY KEY CONSTRAINT siparisler_teklif_onay_nedeni_surum REFERENCES siparisler_teklif_surumu (id),
  indirim numeric(5,2) CONSTRAINT siparisler_teklif_onay_nedeni_indirim CHECK (indirim > 0 AND indirim <= 100),
  tutar numeric(20,2),
  sinir numeric(20,2) CONSTRAINT siparisler_teklif_onay_nedeni_sinir CHECK (sinir > 0),
  sinir_para_birimi char(3) CONSTRAINT siparisler_teklif_onay_nedeni_para_birimi CHECK (sinir_para_birimi ~ '^[A-Z]{3}$'),
  -- Teklifin ve sınırın TL kuru; para birimleri aynıysa ikisi de boştur, kaydı olmayan kur boş kalır.
  kur numeric(18,6) CONSTRAINT siparisler_teklif_onay_nedeni_kur CHECK (kur > 0),
  sinir_kuru numeric(18,6) CONSTRAINT siparisler_teklif_onay_nedeni_sinir_kuru CHECK (sinir_kuru > 0),
  kur_gunu date,
  CONSTRAINT siparisler_teklif_onay_nedeni_dolu CHECK (indirim IS NOT NULL OR tutar IS NOT NULL),
  CONSTRAINT siparisler_teklif_onay_nedeni_tutar CHECK (
    (tutar IS NULL) = (sinir IS NULL) AND (tutar IS NULL) = (sinir_para_birimi IS NULL)
    AND (tutar IS NOT NULL OR (kur IS NULL AND sinir_kuru IS NULL AND kur_gunu IS NULL)))
);
CREATE TRIGGER siparisler_teklif_onay_nedeni_yalniz_ekleme BEFORE UPDATE OR DELETE ON siparisler_teklif_onay_nedeni
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
