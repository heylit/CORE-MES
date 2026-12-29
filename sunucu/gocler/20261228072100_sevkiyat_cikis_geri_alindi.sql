-- 5421: depo çıkışı geri alınan fason gidişinin hareketi yazılı kalır, parçası depodadır; Üretim akışından yazılan gidişten bu damgayla ayrılır.
ALTER TABLE sevkiyat_bekleyen
  ADD COLUMN cikis_geri_alindi timestamptz,
  ADD CONSTRAINT sevkiyat_bekleyen_cikis_geri_alindi CHECK (cikis_geri_alindi IS NULL OR yon = 'gidis');
