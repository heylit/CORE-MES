-- 4881 D3b (27.12.2026, b): denetim bulgusundan açılan düzeltici faaliyeti Genel Müdür ya da yardımcısı kapatır. Kurul imza izinleri değişmez.
-- Göç yalnız ekler: var olan satır, rol ve kişi ataması değişmez.

-- Beklenen rol yoksa göç hangi rol olduğunu söyleyerek durur.
DO $$
DECLARE eksik text;
BEGIN
  SELECT string_agg(b.kod, ', ' ORDER BY b.kod) INTO eksik
    FROM unnest(ARRAY['genel_mudur', 'genel_mudur_yardimcisi']) AS b (kod)
   WHERE NOT EXISTS (SELECT 1 FROM rol r WHERE r.kod = b.kod);
  IF eksik IS NOT NULL THEN RAISE EXCEPTION 'Beklenen rol bulunamadı: %', eksik; END IF;
END $$;

INSERT INTO rol_islemi (rol_id, islem)
SELECT r.id, 'kalite-merkezi.denetim-dofu-kapat' FROM rol r WHERE r.kod IN ('genel_mudur', 'genel_mudur_yardimcisi')
ON CONFLICT (rol_id, islem) DO NOTHING;
