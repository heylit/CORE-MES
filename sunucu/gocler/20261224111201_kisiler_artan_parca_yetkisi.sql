-- 4985: bitmiş işten artan parçayı başka işe verme ayrı işlemdir (stok.artan-ver); Planlama ve müdürler verir. Yalnız ekleme; var olan satır değişmez.
DO $$
DECLARE eklenen int;
BEGIN
  INSERT INTO rol_islemi (rol_id, islem)
  SELECT r.id, 'stok.artan-ver'
    FROM rol r
   WHERE r.kod IN ('planlama_muduru', 'planlama_proje', 'uretim_muduru', 'mudur', 'genel_mudur', 'genel_mudur_yardimcisi')
  ON CONFLICT (rol_id, islem) DO NOTHING;
  GET DIAGNOSTICS eklenen = ROW_COUNT;
  RAISE NOTICE '4985: % role artan parça yetkisi eklendi', eklenen;
END $$;
