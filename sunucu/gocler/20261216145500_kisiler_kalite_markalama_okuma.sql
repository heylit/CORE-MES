-- 4527 a (16.12.2026, kullanıcı "Kalite salt okur"): Kalite rolü Markalama sayfasını görür (markalanan malzemeler ve seri izleme,
-- müşteri şikayetinde ilk bakan kalite). Yalnız sayfa satırı: seri verme, tanım ve birim durumu yazma ayrı işlemdir, kaliteye verilmez.
-- Yalnız ekleme; var olan satır değişmez.
INSERT INTO rol_islemi (rol_id, islem)
SELECT id, 'sayfa.markalama' FROM rol WHERE kod = 'kalite'
ON CONFLICT (rol_id, islem) DO NOTHING;
