-- 4947 madde 25 a: planlama projede yalnız hedefin harcanan yüzdesini görür. Yalnız ekleme; maliyet okuma yetkisi (finans.maliyet-oku) verilmez.
DO $$
DECLARE eklenen int;
BEGIN
  INSERT INTO rol_islemi (rol_id, islem)
  SELECT r.id, 'projeler.maliyet-yuzdesi-oku'
    FROM rol r
   WHERE r.kod IN ('planlama_muduru', 'planlama_proje')
  ON CONFLICT (rol_id, islem) DO NOTHING;
  GET DIAGNOSTICS eklenen = ROW_COUNT;
  RAISE NOTICE '4947: % role proje harcama yüzdesini görme yetkisi eklendi', eklenen;
END $$;
