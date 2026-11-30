-- 3921 a (29.11.2026): müdür de kartsız başlatma iznini onaylar; işlem üretim müdürü ve yöneticiyle aynıdır (yeni yetki yok).
-- Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır: yanlış yazılan satır sessizce düşmez.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem
  FROM (VALUES ('mudur', 'uretim-emirleri.kartsiz-baslat')) AS m (kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
