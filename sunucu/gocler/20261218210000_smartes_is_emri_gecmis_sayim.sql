-- 4619: SmartES'ten alınan emrin senkron açılışından bugüne üretim sayıları bir kez, 24 saatlik parçalarla okunur; imleç, bitiş ve son hata satırda durur.
ALTER TABLE smartes_is_emri
  ADD COLUMN gecmis_sayim_imlec timestamptz,
  ADD COLUMN gecmis_sayim_bitti timestamptz,
  ADD COLUMN gecmis_sayim_hata text CONSTRAINT smartes_is_emri_gecmis_sayim_hata CHECK (gecmis_sayim_hata IS NULL OR length(gecmis_sayim_hata) BETWEEN 1 AND 2000);
