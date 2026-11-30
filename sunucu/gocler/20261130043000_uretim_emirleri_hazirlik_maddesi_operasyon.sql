-- 3948 (kullanıcı kararı b ve 3949, 30.11): operasyona özgü hazırlık maddeleri. Yalnız eklenir: boş olabilen sütun, yeni sistem maddeleri; var olan satır değişmez.
-- operasyon_gruplari NULL: madde her türde (bugünkü davranış); dolu: yalnız bu operasyon gruplarında gerekli, başka türde şablon satırı yoksa "Gerekmez".
ALTER TABLE uretim_emirleri_hazirlik_maddesi ADD COLUMN operasyon_gruplari text[]
  CONSTRAINT uretim_emirleri_hazirlik_maddesi_operasyon_gruplari CHECK (
    operasyon_gruplari IS NULL OR (cardinality(operasyon_gruplari) > 0
      AND operasyon_gruplari <@ ARRAY['KES', 'SKL', 'TAL', 'KYN', 'ISL', 'YZY', 'KAP', 'BOY', 'MRK', 'MON', 'KAL', 'PAK', 'FAS']::text[]));

-- Sistem maddesi kod listesiyle aynıdır (2146-1 a); yeni kodlar listeye girer. Kısıt daralmaz, var olan satır yine geçer.
ALTER TABLE uretim_emirleri_hazirlik_maddesi DROP CONSTRAINT uretim_emirleri_hazirlik_maddesi_sistem;
ALTER TABLE uretim_emirleri_hazirlik_maddesi ADD CONSTRAINT uretim_emirleri_hazirlik_maddesi_sistem
  CHECK (sistem = (kod IN ('cnc', 'cizim', 'yayin', 'rota', 'malzeme', 'takim-omru', 'takim-hazirla', 'makine', 'talimat', 'ek-madde', 'aparat', 'olcu-aleti',
    'ayna', 'sifir-noktasi', 'kaynak-sarf', 'wps', 'banyo', 'kontrol-plani', 'sertifika', 'irsaliye',
    'markalama-icerik', 'markalama-program', 'kenar-sarti', 'el-aleti', 'depo-yeri', 'ambalaj', 'paket-etiketi')));

-- Ad ve kısa ad paylasilan/sozlesme/uretim-emirleri.ts OPERASYONA_OZGU_MADDE_ADI ile aynıdır; sonradan ayar ekranından değişebilir ya da kapatılabilir.
INSERT INTO uretim_emirleri_hazirlik_maddesi (kod, ad, kisa, sira, sistem, durduran, operasyon_gruplari) VALUES
  ('ayna', 'Ayna / pens / bağlama hazır', 'Bağlama', 130, true, false, ARRAY['TAL']),
  ('sifir-noktasi', 'Sıfır noktası alındı', 'Sıfır', 140, true, false, ARRAY['TAL']),
  ('kaynak-sarf', 'Kaynak teli ve gazı hazır', 'Tel / gaz', 150, true, false, ARRAY['KYN']),
  ('wps', 'Kaynak talimatı (WPS) geçerli', 'WPS', 160, true, false, ARRAY['KYN']),
  ('banyo', 'Banyo / kabin hazır', 'Banyo', 170, true, false, ARRAY['KAP', 'BOY']),
  ('kontrol-plani', 'Kontrol planı hazır', 'Kontrol planı', 180, true, false, ARRAY['KAL']),
  ('sertifika', 'Malzeme sertifikası / tedarikçi belgesi geldi', 'Sertifika', 190, true, false, ARRAY['KAL']),
  ('irsaliye', 'Sevk irsaliyesi hazır', 'İrsaliye', 200, true, false, ARRAY['FAS', 'PAK']),
  ('markalama-icerik', 'Markalama içeriği (yazı, kod, logo) onaylı', 'Markalama içeriği', 210, true, false, ARRAY['MRK']),
  ('markalama-program', 'Markalama programı / şablonu hazır', 'Markalama prog.', 220, true, false, ARRAY['MRK']),
  ('kenar-sarti', 'Kenar şartı belli (çapak, pah, yüzey)', 'Kenar şartı', 230, true, false, ARRAY['YZY']),
  ('el-aleti', 'El aletleri ve aşındırıcılar hazır', 'El aleti', 240, true, false, ARRAY['YZY']),
  ('depo-yeri', 'Depo yeri / raf ayrıldı', 'Depo yeri', 250, true, false, ARRAY['PAK']),
  ('ambalaj', 'Ambalaj malzemesi hazır', 'Ambalaj', 260, true, false, ARRAY['PAK']),
  ('paket-etiketi', 'Etiket ve paketleme talimatı hazır', 'Paket etiketi', 270, true, false, ARRAY['PAK']);
-- Geri alma: maddeler silinmez (tetik), kapatılır (acik = false); sütun boşken kaldırılabilir.
