-- 4947 madde 23 a: Logo'ya gitmeyen belgeyi düzeltecek kişi kendisi görür. Yalnız ekleme; yeniden gönderme yetkisi verilmez.
DO $$
DECLARE eklenen int;
BEGIN
  INSERT INTO rol_islemi (rol_id, islem)
  SELECT r.id, 'logo.giden-oku'
    FROM rol r
   WHERE r.kod IN ('satin_alma', 'satin_alma_muduru', 'muhasebe_finans')
  ON CONFLICT (rol_id, islem) DO NOTHING;
  GET DIAGNOSTICS eklenen = ROW_COUNT;
  RAISE NOTICE '4947: % role gitmeyen Logo belgelerini görme yetkisi eklendi', eklenen;
END $$;
