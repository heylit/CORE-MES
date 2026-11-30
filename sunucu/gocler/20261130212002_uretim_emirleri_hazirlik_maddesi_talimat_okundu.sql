-- 3968 a (kullanıcı kararı 30.11): "Talimat okundu" hazırlık maddesi. Yalnız eklenir; varsayılan kapalıdır (acik = false), kapalıyken bugünkü akış
-- değişmez. Açılınca başlatmayı durdurur (kod listesi; tablodaki durduran bayrağı yalnız kapatılamayan üç madde içindir, bu madde kapatılabilir).
ALTER TABLE uretim_emirleri_hazirlik_maddesi DROP CONSTRAINT uretim_emirleri_hazirlik_maddesi_sistem;
ALTER TABLE uretim_emirleri_hazirlik_maddesi ADD CONSTRAINT uretim_emirleri_hazirlik_maddesi_sistem
  CHECK (sistem = (kod IN ('cnc', 'cizim', 'yayin', 'rota', 'malzeme', 'takim-omru', 'takim-hazirla', 'makine', 'talimat', 'ek-madde', 'aparat', 'olcu-aleti',
    'ayna', 'sifir-noktasi', 'kaynak-sarf', 'wps', 'banyo', 'kontrol-plani', 'sertifika', 'irsaliye',
    'markalama-icerik', 'markalama-program', 'kenar-sarti', 'el-aleti', 'depo-yeri', 'ambalaj', 'paket-etiketi', 'talimat-okundu')));

INSERT INTO uretim_emirleri_hazirlik_maddesi (kod, ad, kisa, sira, acik, sistem, durduran) VALUES
  ('talimat-okundu', 'Talimat okundu', 'Talimat okundu', 280, false, true, false);
-- Geri alma: madde silinmez, kapatılır (acik = false).
