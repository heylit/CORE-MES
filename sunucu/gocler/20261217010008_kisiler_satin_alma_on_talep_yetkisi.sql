-- 4541 a (16.12.2026): ön talebi görme ve talebe çevirme ayrı işlemdir (satin-alma.on-talep). Planlama, müdür ve satın alma
-- rollerine verilir; talep açan öteki roller (bakım, kalite, depo ...) ön talebi artık görmez. Yalnız ekleme; var olan satır değişmez.
DO $$
DECLARE eklenen int;
BEGIN
  INSERT INTO rol_islemi (rol_id, islem)
  SELECT r.id, 'satin-alma.on-talep'
    FROM rol r
   WHERE r.kod IN ('planlama_muduru', 'planlama_proje', 'mudur', 'satin_alma', 'satin_alma_muduru')
  ON CONFLICT (rol_id, islem) DO NOTHING;
  GET DIAGNOSTICS eklenen = ROW_COUNT;
  RAISE NOTICE '4541: % role ön talep yetkisi eklendi', eklenen;
END $$;
