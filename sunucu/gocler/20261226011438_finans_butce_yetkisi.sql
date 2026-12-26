-- 4947 madde 22, Soru 1 a: bütçeyi muhasebe ve finans girer, Genel Müdür onaylar. Yalnız ekleme.
DO $$
DECLARE eklenen int;
BEGIN
  INSERT INTO rol_islemi (rol_id, islem)
  SELECT r.id, x.islem
    FROM rol r JOIN (VALUES ('muhasebe_finans', 'finans.butce-yaz'), ('genel_mudur', 'finans.butce-onayla')) AS x (kod, islem) ON x.kod = r.kod
  ON CONFLICT (rol_id, islem) DO NOTHING;
  GET DIAGNOSTICS eklenen = ROW_COUNT;
  RAISE NOTICE '4947: % role yıllık bütçe yetkisi eklendi', eklenen;
END $$;
