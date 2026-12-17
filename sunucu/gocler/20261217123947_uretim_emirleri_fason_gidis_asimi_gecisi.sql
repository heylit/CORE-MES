-- 4560 D2 (karar 17.12 madde 3): Üretim akışından fasona gidiş, önceki adımda sayılmamış parçayı onayla gönderince iz 'fason-gidis-asimi'
-- kuralı ve 'elle' kipiyle yazılır. Yalnız genişletme: var olan satırlar değişmez (NOT VALID + VALIDATE).
ALTER TABLE emir_adimi_kural_gecisi
  DROP CONSTRAINT emir_adimi_kural_gecisi_kural_degeri,
  DROP CONSTRAINT emir_adimi_kural_gecisi_elle_kurali,
  ADD CONSTRAINT emir_adimi_kural_gecisi_kural_degeri CHECK (kural IN (
    'makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi',
    'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti',
    'hedef-asimi', 'eksik-bitirme', 'talimat-eksigi',
    'ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok',
    'bekleme-bitmedi',
    'emir-beklemede',
    'ilk-parca-bitirme',
    'fason-gidis-asimi'
  )) NOT VALID,
  ADD CONSTRAINT emir_adimi_kural_gecisi_elle_kurali CHECK (
    (kip = 'elle' AND kural IN ('makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi', 'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok',
                                'ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok', 'fason-gidis-asimi'))
    OR (kip = 'gec' AND kural = 'malzeme-yok')
    OR (kip <> 'elle' AND kural NOT IN ('ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok', 'fason-gidis-asimi'))
  ) NOT VALID;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_kural_degeri;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_elle_kurali;
