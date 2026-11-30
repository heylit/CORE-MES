-- Depo statülü parçayı serbeste çevirir (kullanıcı kararı 3999 b, 30.11.2026): emir kapanışında istasyonda adım statülü parça
-- kalırsa depo onu Stok > malzeme ayrıntısında "Serbeste çevir" ile serbest stoğa alır, sonra taşır ya da fire çıkışı yapar.
-- 14.10.2026 kararı (kart #1208, "depoya verilmez") bu kararla değişti; müdürün satırı aynen kalır.

DO $$
DECLARE satir bigint;
BEGIN
  SELECT count(*) INTO satir FROM rol_islemi WHERE islem = 'stok.statu-degistir';
  RAISE NOTICE 'rol_islemi: % stok.statu-degistir satırı var; göç yalnız satır ekler', satir;
END $$;

-- Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır: yanlış yazılan satır sessizce düşmez.
-- Yetki Yöneticinin Yetkiler ekranından önceden verilmişse satır olduğu gibi kalır; göç durmaz.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem
  FROM (VALUES
    ('depo', 'stok.statu-degistir')
  ) AS m (kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
