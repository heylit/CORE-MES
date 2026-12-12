-- 4426 yetki kartı a (12.12.2026): Takvim sayfası Planlama ve Proje rolüne açılır. Takvim yalnız okur; her kaynak kendi modülünün
-- okuma işlemiyle süzülür. Yalnız ekler; var olan satır değişmez, silinmez. Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem
  FROM (VALUES ('planlama_proje', 'sayfa.takvim'), ('planlama_proje', 'takvim.oku')) AS m (kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
