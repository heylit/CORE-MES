-- Şartname ve talimatlar Proses menüsüne alındı (kart 4099, kullanıcı kararı 4099 a): sayfayı Reçete ve Rota'da gören CAM, genel müdür
-- ve genel müdür yardımcısı Proses'i salt okur. Yalnız okuma işlemi ve sayfa; göç yalnız satır ekler, var olan satıra dokunmaz.

-- Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır: yanlış yazılan satır sessizce düşmez.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = r.kod), m.islem
  FROM (VALUES ('cam'), ('genel_mudur'), ('genel_mudur_yardimcisi')) AS r (kod)
 CROSS JOIN (VALUES ('proses.oku'), ('sayfa.proses')) AS m (islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
