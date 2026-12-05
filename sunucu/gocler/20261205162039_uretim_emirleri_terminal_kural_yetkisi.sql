-- 4213 karar 3 (04.12.2026): Üretim Terminali başlatma ve bitirme kurallarının kipini yönetici ve üretim müdürü değiştirir.
-- Yönetici bayraklıdır (satır gerekmez). Yalnız ekler; var olan satır değişmez, silinmez.
-- Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır: yanlış yazılan satır sessizce düşmez.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem
  FROM (VALUES ('uretim_muduru', 'uretim-emirleri.terminal-kural')) AS m (kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
