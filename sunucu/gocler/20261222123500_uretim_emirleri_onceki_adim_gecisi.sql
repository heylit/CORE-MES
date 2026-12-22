-- 4697 (kullanıcı 22.12): önceki adımın hatalı/rework'teki ya da teslim alınmamış parçası varken başlatma ayarla geçilince iz
-- 'onceki-hatali' ve 'onceki-teslim' kurallarıyla, 'gec' kipiyle yazılır. Yalnız genişletme: var olan satırlar değişmez (NOT VALID +
-- VALIDATE); liste 20261222102500'ün tam kümesi ve yeni değerler. Elle kipi kısıtına (elle_kurali)
-- dokunulmaz: bu kurallar elle kipiyle yazılmaz.
ALTER TABLE emir_adimi_kural_gecisi
  DROP CONSTRAINT emir_adimi_kural_gecisi_kural_degeri,
  ADD CONSTRAINT emir_adimi_kural_gecisi_kural_degeri CHECK (kural IN (
    'makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi',
    'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti',
    'hedef-asimi', 'eksik-bitirme', 'talimat-eksigi',
    'ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok',
    'bekleme-bitmedi',
    'emir-beklemede',
    'ilk-parca-bitirme',
    'fason-gidis-asimi',
    'smartes-calisiyor',
    'lotta-hurda',
    'fason-sira',
    'emir-makinesi-disi',
    'onceki-hatali', 'onceki-teslim'
  )) NOT VALID;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_kural_degeri;
