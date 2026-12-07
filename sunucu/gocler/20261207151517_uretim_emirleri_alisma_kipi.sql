-- Alışma kipi (4271, karar 07.12 madde 1 ve 2): Üretim Terminali'nde veri bozmayan engeller tek ayarla geçilir; her geçiş aynı deftere
-- 'alisma' kipiyle, gerekçesiz yazılır. Kural ve eylem listeleri genişler; var olan satırlar değişmez (NOT VALID + VALIDATE).
ALTER TABLE emir_adimi_kural_gecisi
  DROP CONSTRAINT emir_adimi_kural_gecisi_kural_degeri,
  DROP CONSTRAINT emir_adimi_kural_gecisi_kip_degeri,
  DROP CONSTRAINT emir_adimi_kural_gecisi_eylem_degeri,
  ADD CONSTRAINT emir_adimi_kural_gecisi_kural_degeri CHECK (kural IN (
    'makine-ayrimi', 'atama-disi', 'cnc-kurulumu',
    'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti'
  )) NOT VALID,
  ADD CONSTRAINT emir_adimi_kural_gecisi_kip_degeri CHECK (kip IN ('sor', 'gec', 'alisma')) NOT VALID,
  ADD CONSTRAINT emir_adimi_kural_gecisi_eylem_degeri CHECK (eylem IN ('baslat', 'devam', 'devral', 'ayar', 'katil', 'sayim', 'onay', 'bitir', 'durus', 'hurda')) NOT VALID,
  -- Sunucu engelleri (ilk üç kural) alışma kipinde geçilmez; alışma kuralları yalnız alışma kipinde yazılır.
  ADD CONSTRAINT emir_adimi_kural_gecisi_alisma_kurali CHECK (
    (kip = 'alisma') = (kural IN ('kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti'))
  ) NOT VALID;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_kural_degeri;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_kip_degeri;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_eylem_degeri;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_alisma_kurali;
-- Alışma kipinde geçilenler listesi zamana göre sayfalanır.
CREATE INDEX emir_adimi_kural_gecisi_alisma_idx ON emir_adimi_kural_gecisi (zaman, id) WHERE kip = 'alisma';
