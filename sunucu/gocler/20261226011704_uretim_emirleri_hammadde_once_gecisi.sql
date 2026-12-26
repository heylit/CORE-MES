-- 4924 D3 (kullanıcı 24.12): Üretim akışında üretim saati hammaddenin mal kabulünden önceyse giriş onayla yazılır; iz 'hammadde-once' kuralı ve
-- 'elle' kipiyle. Yalnız genişletme: var olan satırlar değişmez (NOT VALID + VALIDATE); listeler 20261222143000 ve 20261221130000'ün tam
-- kümesi ve yeni değer. Geri almadan önce yeni kuralla yazılmış satırlar taşınır: dar liste onları reddeder.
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
    'fason-gidis-asimi',
    'smartes-calisiyor',
    'lotta-hurda',
    'fason-sira',
    'emir-makinesi-disi',
    'onceki-hatali', 'onceki-teslim',
    'kartsiz-baslatma',
    'hammadde-once'
  )) NOT VALID,
  ADD CONSTRAINT emir_adimi_kural_gecisi_elle_kurali CHECK (
    (kip = 'elle' AND kural IN ('makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi', 'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok',
                                'ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok', 'fason-gidis-asimi', 'fason-sira', 'hammadde-once'))
    OR (kip = 'gec' AND kural = 'malzeme-yok')
    OR (kip <> 'elle' AND kural NOT IN ('ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok', 'fason-gidis-asimi', 'fason-sira', 'hammadde-once'))
  ) NOT VALID;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_kural_degeri;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_elle_kurali;
