-- 5587: satın alma ayarlarının durduğu Sistem Ayarları sayfasını Satın Alma Müdürü de açar; görünen konular rolün kendi işlemleriyle sınırlıdır.
INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.ayarlar' FROM rol WHERE kod = 'satin_alma_muduru'
ON CONFLICT (rol_id, islem) DO NOTHING;
