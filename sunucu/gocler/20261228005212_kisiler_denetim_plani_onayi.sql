-- 4881 D4 (27.12.2026, a): yıllık denetim planını yalnız Genel Müdür onaylar. Göç yalnız ekler: var olan satır, rol ve kişi ataması değişmez.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM rol WHERE kod = 'genel_mudur') THEN RAISE EXCEPTION 'Beklenen rol bulunamadı: genel_mudur'; END IF;
END $$;

INSERT INTO rol_islemi (rol_id, islem)
SELECT r.id, 'denetim-hazirlik.plan-onayla' FROM rol r WHERE r.kod = 'genel_mudur'
ON CONFLICT (rol_id, islem) DO NOTHING;
