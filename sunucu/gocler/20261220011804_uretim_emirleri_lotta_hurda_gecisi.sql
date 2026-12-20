-- 4620 D5c2 (karar madde 3 a, KURGU T8): üretim lotunda operatörün hurda sayımı kural geçişi defterine 'lotta-hurda' kuralıyla yazılır
-- (terminal kipleri). Yalnız genişletme: var olan satırlar değişmez (NOT VALID + VALIDATE); liste 20261219190123'ün tam kümesi ve yeni değer.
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
    'lotta-hurda'
  )) NOT VALID;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_kural_degeri;
