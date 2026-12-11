-- 4390 (kullanıcı 11.12 "a"): terminalde "Malzeme istasyonda yok" Uyarır ile geçilince iz 'malzeme-yok' kuralı ve 'gec' kipiyle yazılır.
-- Yalnız genişletme: öteki dört elle kuralı yine yalnız 'elle' kipiyle yazılır; var olan satırlar değişmez (NOT VALID + VALIDATE).
ALTER TABLE emir_adimi_kural_gecisi
  DROP CONSTRAINT emir_adimi_kural_gecisi_elle_kurali,
  ADD CONSTRAINT emir_adimi_kural_gecisi_elle_kurali CHECK (
    (kip = 'elle' AND kural IN ('makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi', 'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok',
                                'ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok'))
    OR (kip = 'gec' AND kural = 'malzeme-yok')
    OR (kip <> 'elle' AND kural NOT IN ('ilk-parca', 'makine-dolu', 'istasyon-dolu', 'smartes-makinesi', 'malzeme-yok'))
  ) NOT VALID;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_elle_kurali;
