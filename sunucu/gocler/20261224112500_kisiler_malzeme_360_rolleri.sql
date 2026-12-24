-- 4927 MZ-1 (24.12.2026, kullanıcı "Beş rol"): Malzeme 360 sayfası müdür, planlama, satın alma, kalite ve depoya açılır. Yalnız sayfa
-- satırı: fiyat ayrı işlemdir (finans.oku) ve bu göçle verilmez. Bir kerelik ekleme; elle verilmiş satıra dokunulmaz.
-- Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır: yanlış yazılan satır sessizce düşmez.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = m.kod), 'sayfa.malzeme-izi'
  FROM (VALUES ('mudur'), ('planlama_proje'), ('satin_alma'), ('kalite'), ('depo')) AS m (kod)
ON CONFLICT (rol_id, islem) DO NOTHING;
