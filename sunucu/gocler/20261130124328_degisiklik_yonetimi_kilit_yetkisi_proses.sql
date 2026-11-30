-- 3998-2 d: parça konfigürasyonunu ilk kez kilitleme yetkisi proses mühendisine şimdi verilir (yönetici her işlemi taşır). Yalnız ekleme.
-- Bilinmeyen rol kodu NOT NULL'a takılır.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = 'proses_muhendisi'), 'degisiklik-yonetimi.konfigurasyon-kilitle'
ON CONFLICT (rol_id, islem) DO NOTHING;
