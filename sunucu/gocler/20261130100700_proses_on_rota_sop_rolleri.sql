-- Ön rota ve SOP işlemleri (3958-3 a, 3957-3 a): ön rotayı proses mühendisi ve planlama yazar; varsayılan SOP'u proses mühendisi ve
-- kalite yazar, üretim müdürü onaylar. Planlama müdürü ön rota sayfasını görmek için proses okumasını da alır. Yalnız satır ekler.

-- Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır: yanlış yazılan satır sessizce düşmez.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = v.kod), v.islem
  FROM (VALUES
    ('proses_muhendisi', 'proses.on-rota-yaz'),
    ('planlama_proje', 'proses.on-rota-yaz'),
    ('planlama_muduru', 'proses.on-rota-yaz'),
    ('planlama_muduru', 'proses.oku'),
    ('planlama_muduru', 'sayfa.proses'),
    ('proses_muhendisi', 'proses.sop-yaz'),
    ('kalite', 'proses.sop-yaz'),
    ('uretim_muduru', 'proses.sop-onayla')
  ) AS v (kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
