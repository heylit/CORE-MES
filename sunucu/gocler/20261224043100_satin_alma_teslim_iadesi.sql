-- 4829: tedarikçiye iade edilen parçanın eksi teslimi. Mal kabul düzeltmesinin ters kaydından ayrılır: iadede mal gelmiştir (irsaliyesi, kalite
-- sonucu ve sipariş kilidi durur), yalnız yenisi beklenir ya da siparişi aşan kısmı düşer.
ALTER TABLE satin_alma_teslim ADD COLUMN iade boolean NOT NULL DEFAULT false
  CONSTRAINT satin_alma_teslim_iade_eksi CHECK (NOT iade OR miktar < 0);
