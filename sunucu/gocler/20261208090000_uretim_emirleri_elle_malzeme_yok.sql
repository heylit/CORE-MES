-- 4275 D2c (kart "a"; kullanıcı 08.12): elle girişte "malzeme istasyonda yok" de Uyarıyla geçilir ve 'elle' kipiyle deftere yazılır;
-- terminalde karşılığı yoktur. Yalnız genişletme: var olan satırlar değişmez (NOT VALID + VALIDATE, Risk e6).
ALTER TABLE emir_adimi_kural_gecisi
  DROP CONSTRAINT emir_adimi_kural_gecisi_kural_degeri,
  DROP CONSTRAINT emir_adimi_kural_gecisi_elle_kurali,
  ADD CONSTRAINT emir_adimi_kural_gecisi_kural_degeri CHECK (kural IN (
    'makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi',
    'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti',
    'hedef-asimi', 'eksik-bitirme', 'talimat-eksigi',
    'ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok'
  )) NOT VALID,
  -- Elle girişin beş kuralı yalnız elle kipiyle yazılır; terminalin kendi engelleri elle kipiyle yazılmaz.
  ADD CONSTRAINT emir_adimi_kural_gecisi_elle_kurali CHECK (
    (kip = 'elle' AND kural IN ('makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi', 'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok',
                                'ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok'))
    OR (kip <> 'elle' AND kural NOT IN ('ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok'))
  ) NOT VALID;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_kural_degeri;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_elle_kurali;
