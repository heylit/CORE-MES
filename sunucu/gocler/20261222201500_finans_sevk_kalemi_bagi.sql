-- Firmanın depodan aldığı ürünün sevkiyat işi yoktur (4720); satış faturası bu sevke işle değil kalemle bağlanır.
-- Sütun boş olabilir, eski belgelerde boş kalır; veri değişmez.
ALTER TABLE finans_belge
  ADD COLUMN sevk_kalemi_id int CONSTRAINT finans_belge_sevk_kalemi REFERENCES sevkiyat_bekleyen (id),
  ADD CONSTRAINT finans_belge_sevk_kalemi_siparisli CHECK (sevk_kalemi_id IS NULL OR siparis_id IS NOT NULL),
  ADD CONSTRAINT finans_belge_sevk_tek_bag CHECK (sevk_kalemi_id IS NULL OR sevkiyat_isi_id IS NULL);

-- Bir kalem tek satış faturasıyla faturalanır; iptal edilen fatura ve asılın kalemini taşıyan iade sayılmaz.
CREATE UNIQUE INDEX finans_belge_sevk_kalemi_tek ON finans_belge (sevk_kalemi_id) WHERE tur = 'fatura' AND durum <> 'iptal';
CREATE INDEX finans_belge_sevk_kalemi_dizini ON finans_belge (sevk_kalemi_id) WHERE sevk_kalemi_id IS NOT NULL;
