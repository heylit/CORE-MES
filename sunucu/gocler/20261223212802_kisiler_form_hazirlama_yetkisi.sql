-- 4886 (Soru Merkezi, 23.12.2026, "b"): müdürler ve kalite form hazırlar ve yayımlar, ayrı onay yok. Yalnız sistem rollerine satır ekler.
-- Bölüm, numara öneki ve okuyanları genişletme (formlar.ayar-yaz) hiçbir role verilmez.
-- Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır: yanlış yazılan satır sessizce düşmez.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = m.kod), 'formlar.sablon-yaz'
  FROM (VALUES ('genel_mudur'), ('genel_mudur_yardimcisi'), ('kalite'), ('mudur'), ('planlama_muduru'), ('satin_alma_muduru'), ('uretim_muduru')) AS m (kod)
ON CONFLICT (rol_id, islem) DO NOTHING;
