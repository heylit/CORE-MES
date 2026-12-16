-- 4513 madde 5 (karar a, 15.12): tedarikçi değerlendirme işlemleri. Görme satın alma, Kalite ve planlama; form satın almada; onay
-- Kalite'de; yeniden açma yalnız yönetici bayraklı rolde (satırsız). Bir kerelik ekleme; var olan satıra dokunulmaz.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem
  FROM (VALUES
    ('satin_alma', 'kalite-merkezi.tedarikci-gor'),
    ('satin_alma', 'kalite-merkezi.tedarikci-degerlendir'),
    ('kalite', 'kalite-merkezi.tedarikci-gor'),
    ('kalite', 'kalite-merkezi.tedarikci-onayla'),
    -- Kalite Satın Alma'yı yalnız Tedarikçiler > Değerlendirme ile görür (Risk T5-1); sayfa.satin-alma verilmez.
    ('kalite', 'sayfa.tedarikci-degerlendirme'),
    ('planlama_proje', 'kalite-merkezi.tedarikci-gor')
  ) AS m (kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
