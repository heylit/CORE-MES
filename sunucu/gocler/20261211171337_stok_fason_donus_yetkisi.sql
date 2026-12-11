-- 4394 yetki kartı a (11.12.2026): fason dönüşünü Üretim akışından yazan dar işlem; planlama ve üretim müdürü alır.
-- Mal kabul ucu bu işlemle yalnız fason işine bağlı dönüş satırını kabul eder. Yalnız ekler; var olan satır değişmez, silinmez.
-- Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır: yanlış yazılan satır sessizce düşmez.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem
  FROM (VALUES ('planlama_proje', 'stok.fason-donus'), ('planlama_muduru', 'stok.fason-donus'), ('uretim_muduru', 'stok.fason-donus')) AS m (kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
