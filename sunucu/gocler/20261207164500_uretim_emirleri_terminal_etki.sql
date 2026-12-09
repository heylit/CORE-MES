-- 4273 (karar 07.12 madde 3 ve 5; G1, G2): hazırlık maddesinin başlatmadaki etkisi (durdur: Durdurur, sor: Gerekçeyle geç, gec: Uyarır)
-- madde tablosunda durur; özel madde veridir, sabit ayar anahtarı alamaz. 4213-2 CNC kipi maddeye taşınır, CNC maddesinin adı "NC program"
-- olur. durduran sütunu ve eski CNC ayar satırı silinmez, artık okunmaz. Geçiş defteri yeni kuralları ve hazırlık maddesi kodunu alır;
-- alışma kısıtı tek yöne daralır (Risk s): eski 'alisma' izleri kalır, aynı kurallar 'gec'/'sor' kipiyle de yazılabilir. Veri silinmez.
ALTER TABLE uretim_emirleri_hazirlik_maddesi
  DROP CONSTRAINT uretim_emirleri_hazirlik_maddesi_durduran,
  ADD COLUMN etki text NOT NULL DEFAULT 'gec' CONSTRAINT uretim_emirleri_hazirlik_maddesi_etki CHECK (etki IN ('durdur', 'sor', 'gec'));

-- Kurulum varsayılanı bugünkü davranıştır: çizim, yayın ve talimat okundu durdurur; CNC 4213-2 ayarının değerini alır (satır yoksa ya da
-- değer tanınmıyorsa ayarın varsayılanı 'gec'); öteki ve özel maddeler uyarır (2146-1 a).
UPDATE uretim_emirleri_hazirlik_maddesi SET etki = 'durdur', surum = surum + 1 WHERE kod IN ('cizim', 'yayin', 'talimat-okundu');
UPDATE uretim_emirleri_hazirlik_maddesi
   SET etki = COALESCE((SELECT CASE a.deger #>> '{}' WHEN 'durdur' THEN 'durdur' WHEN 'sor' THEN 'sor' WHEN 'gec' THEN 'gec' END
                          FROM ayar a WHERE a.anahtar = 'uretim-emirleri.terminal-cnc-kurulumu'), 'gec'),
       ad = CASE WHEN ad = 'CNC kurulumu' THEN 'NC program' ELSE ad END,
       kisa = CASE WHEN kisa = 'CNC' THEN 'NC' ELSE kisa END,
       surum = surum + 1
 WHERE kod = 'cnc';

-- Çizim revizyonu (121 a) ve yayın hiçbir etkide geçilmez. Risk K1 (3396 a): CNC, çizim ve yayın kapatılamaz; kilit artık okunmayan
-- durduran sütununa değil koda bağlıdır.
ALTER TABLE uretim_emirleri_hazirlik_maddesi
  ADD CONSTRAINT uretim_emirleri_hazirlik_maddesi_etki_kilit CHECK (kod NOT IN ('cizim', 'yayin') OR etki = 'durdur'),
  ADD CONSTRAINT uretim_emirleri_hazirlik_maddesi_kapanmaz CHECK (kod NOT IN ('cnc', 'cizim', 'yayin') OR acik);

ALTER TABLE emir_adimi_kural_gecisi
  ADD COLUMN hazirlik_maddesi text,
  DROP CONSTRAINT emir_adimi_kural_gecisi_kural_degeri,
  DROP CONSTRAINT emir_adimi_kural_gecisi_alisma_kurali,
  ADD CONSTRAINT emir_adimi_kural_gecisi_kural_degeri CHECK (kural IN (
    'makine-ayrimi', 'atama-disi', 'cnc-kurulumu', 'hazirlik-maddesi',
    'kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti',
    'hedef-asimi', 'eksik-bitirme', 'talimat-eksigi'
  )) NOT VALID,
  -- Alışma kipi yalnız 4271'in yedi kuralını taşır (eski izler); bu kurallar artık 'gec' ve 'sor' ile de yazılır.
  ADD CONSTRAINT emir_adimi_kural_gecisi_alisma_kurali CHECK (
    kip <> 'alisma' OR kural IN ('kapsam-disi', 'yetkinlik-yok', 'makine-yetkinligi-yok', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti')
  ) NOT VALID,
  -- Risk t: hazırlık maddesi kodu sabit kuralın yanında ayrı alandadır; kısıta dinamik kod girmez.
  ADD CONSTRAINT emir_adimi_kural_gecisi_hazirlik_maddesi CHECK ((kural = 'hazirlik-maddesi') = (hazirlik_maddesi IS NOT NULL)) NOT VALID;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_kural_degeri;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_alisma_kurali;
ALTER TABLE emir_adimi_kural_gecisi VALIDATE CONSTRAINT emir_adimi_kural_gecisi_hazirlik_maddesi;
-- Geçilen kurallar listesi bütün kiplerde zamana göre sayfalanır; ayarlar özeti son 7 günü sayar.
CREATE INDEX emir_adimi_kural_gecisi_zaman_idx ON emir_adimi_kural_gecisi (zaman, id);
