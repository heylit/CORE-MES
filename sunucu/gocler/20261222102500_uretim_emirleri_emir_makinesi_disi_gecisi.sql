-- 4693 D2 (kullanıcı kartı 22.12 madde 1 a): emirde seçili olmayan makinede terminalden gerekçeyle başlatma 'emir-makinesi-disi' kuralıyla iz
-- bırakır. Yalnız genişletme: var olan satırlar değişmez (NOT VALID + VALIDATE); liste 20261221130000'in tam kümesi ve yeni değer.
-- Geri almadan önce yeni kuralla yazılmış satırlar taşınır: dar liste onları reddeder.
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
    'emir-makinesi-disi'
  )) NOT VALID;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_kural_degeri;
