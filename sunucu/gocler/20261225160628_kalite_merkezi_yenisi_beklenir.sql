-- 4829: iade edilen parçanın yenisi beklenir mi. Boş: sorulmadı (eski karar, siparişsiz giriş, yenisi beklenemeyen sipariş); false kişinin
-- "Hayır" dediğidir. Karşılaştırma boş kararı da reddeder: GKK aşamasının satırında karar yoktur.
ALTER TABLE kalite_merkezi_giris_karari ADD COLUMN yenisi_beklenir boolean
  CONSTRAINT kalite_merkezi_giris_karari_yenisi CHECK (yenisi_beklenir IS NULL OR karar IS NOT DISTINCT FROM 'red');
