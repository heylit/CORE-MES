-- 4184 karar 3 a: örtü (silme) katmanını ve tedarikçiye giden görünümü satın alma hazırlar; bunun için çizimi görmesi gerekir.
-- Satın alma rolleri Çizim Merkezi sayfasını ve okumasını alır (yazma almaz). Yalnız satır ekler.
-- Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır: yanlış yazılan satır sessizce düşmez.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = v.kod), v.islem
  FROM (VALUES
    ('satin_alma', 'sayfa.cizimler'),
    ('satin_alma', 'belge-merkezi.oku'),
    ('satin_alma_muduru', 'sayfa.cizimler'),
    ('satin_alma_muduru', 'belge-merkezi.oku')
  ) AS v (kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
