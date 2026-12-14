-- 4471 D3: kural geçişi defterine "ilk parça kararı beklerken bitirme" kuralı girer; kısıt yalnız genişler, veri yazılmaz.
ALTER TABLE emir_adimi_kural_gecisi
  DROP CONSTRAINT emir_adimi_kural_gecisi_kural_degeri,
  ADD CONSTRAINT emir_adimi_kural_gecisi_kural_degeri CHECK (kural IN (
    'makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi',
    'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti',
    'hedef-asimi', 'eksik-bitirme', 'talimat-eksigi',
    'ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok',
    'bekleme-bitmedi',
    'emir-beklemede',
    'ilk-parca-bitirme'
  )) NOT VALID;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_kural_degeri;
