-- 4877 (24.12.2026, c Ciddiyete göre; 27.12.2026, yeni rol açılmaz): majör ve kritik hatalı parçanın kurul imzaları var olan rollere dağıtılır.
-- Kalite yönetim imzasını Müdür verir. kurul-yerine hiçbir role verilmez (yalnız sistem yöneticisi).
-- Göç yalnız ekler: var olan satır, rol ve kişi ataması değişmez.

-- Beklenen rol yoksa göç hangi rol olduğunu söyleyerek durur.
DO $$
DECLARE eksik text;
BEGIN
  SELECT string_agg(b.kod, ', ' ORDER BY b.kod) INTO eksik
    FROM unnest(ARRAY['cam', 'genel_mudur', 'kalite', 'mudur', 'satin_alma', 'satin_alma_muduru', 'uretim_muduru']) AS b (kod)
   WHERE NOT EXISTS (SELECT 1 FROM rol r WHERE r.kod = b.kod);
  IF eksik IS NOT NULL THEN RAISE EXCEPTION 'Beklenen rol bulunamadı: %', eksik; END IF;
END $$;

INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem
  FROM (VALUES
    ('kalite', 'kalite-merkezi.kurul-kalite'),
    ('uretim_muduru', 'kalite-merkezi.kurul-uretim'),
    ('satin_alma', 'kalite-merkezi.kurul-satin-alma'),
    ('satin_alma_muduru', 'kalite-merkezi.kurul-satin-alma'),
    ('cam', 'kalite-merkezi.kurul-cam'),
    -- CAM'in Kalite Merkezi sayfası yoktur; imzayı Onaylar sayfasındaki görevden verir.
    ('cam', 'sayfa.onaylar'),
    ('mudur', 'kalite-merkezi.kurul-kalite-yonetim'),
    ('genel_mudur', 'kalite-merkezi.kurul-genel-mudur')
  ) AS m (kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
