-- 4275 (kart madde 6; karar 07.12 SM3 "c"): Üretim akışından elle üretim girişinde Uyarıyla geçilen engel aynı deftere 'elle' kipiyle,
-- gerekçesiz yazılır (kişi girişi yapandır). Terminalde karşılığı olmayan beş engel (ilk parça kararı, makine ya da istasyon o saatte
-- dolu, SmartES makinesi, malzeme istasyonda yok) kural listesine girer. Yalnız genişletme: var olan satırlar değişmez (NOT VALID + VALIDATE, Risk e6).
ALTER TABLE emir_adimi_kural_gecisi
  DROP CONSTRAINT emir_adimi_kural_gecisi_kural_degeri,
  DROP CONSTRAINT emir_adimi_kural_gecisi_kip_degeri,
  ADD CONSTRAINT emir_adimi_kural_gecisi_kural_degeri CHECK (kural IN (
    'makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi',
    'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti',
    'hedef-asimi', 'eksik-bitirme', 'talimat-eksigi',
    'ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok'
  )) NOT VALID,
  ADD CONSTRAINT emir_adimi_kural_gecisi_kip_degeri CHECK (kip IN ('sor', 'gec', 'alisma', 'elle')) NOT VALID,
  -- Elle izi yalnız elle girişin geçebildiği kurallardadır; terminalin kendi engelleri (makine seçimi, duruşta sayım, muayene
  -- belgesi, kişi kartı, istemci engelleri) elle kipiyle yazılmaz, elle girişin beş kuralı yalnız elle kipiyle yazılır.
  ADD CONSTRAINT emir_adimi_kural_gecisi_elle_kurali CHECK (
    (kip = 'elle' AND kural IN ('makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi', 'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok',
                                'ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok'))
    OR (kip <> 'elle' AND kural NOT IN ('ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok'))
  ) NOT VALID;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_kural_degeri;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_kip_degeri;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_elle_kurali;
