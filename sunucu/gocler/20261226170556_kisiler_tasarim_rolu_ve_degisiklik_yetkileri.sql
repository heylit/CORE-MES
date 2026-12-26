-- 4952 (Soru Merkezi, 24.12.2026; S1 c, S2 a): Tasarım rolü ve değişiklik yönetimi adımlarının rol dağılımı. 3277-4 a yalnız
-- sınıflandırma ve emir açma için değişti: Proses Mühendisi yine onaylamaz, yayınlamaz, karar vermez. ccb-karar hiçbir role verilmez.
-- Göç yalnız ekler: var olan satır, rol ve kişi ataması değişmez; role kişi atanması ekrandandır.

-- Aynı kodla açılmış rol varsa o kullanılır, adı ve bayrağı değişmez.
INSERT INTO rol (kod, ad, yerlesik, yonetici) VALUES ('tasarim', 'Tasarım', true, false) ON CONFLICT (kod) DO NOTHING;

-- Beklenen rol yoksa göç hangi rol olduğunu söyleyerek durur.
DO $$
DECLARE eksik text;
BEGIN
  SELECT string_agg(b.kod, ', ' ORDER BY b.kod) INTO eksik
    FROM unnest(ARRAY['cam', 'depo', 'genel_mudur', 'genel_mudur_yardimcisi', 'kalite', 'mudur', 'planlama_muduru', 'planlama_proje', 'proses_muhendisi', 'satin_alma', 'takimhane_operatoru', 'tasarim', 'uretim_muduru']) AS b (kod)
   WHERE NOT EXISTS (SELECT 1 FROM rol r WHERE r.kod = b.kod);
  IF eksik IS NOT NULL THEN RAISE EXCEPTION 'Beklenen rol bulunamadı: %', eksik; END IF;
END $$;

INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem
  FROM (VALUES
    ('mudur', 'sayfa.degisiklik-yonetimi'),
    ('mudur', 'degisiklik-yonetimi.oku'),
    ('genel_mudur', 'sayfa.degisiklik-yonetimi'),
    ('genel_mudur', 'degisiklik-yonetimi.oku'),
    ('genel_mudur_yardimcisi', 'sayfa.degisiklik-yonetimi'),
    ('genel_mudur_yardimcisi', 'degisiklik-yonetimi.oku'),
    ('planlama_muduru', 'sayfa.degisiklik-yonetimi'),
    ('planlama_muduru', 'degisiklik-yonetimi.ccb-planlama'),
    ('planlama_muduru', 'degisiklik-yonetimi.karar-ver'),
    ('planlama_muduru', 'degisiklik-yonetimi.musteri-onayi'),
    ('planlama_muduru', 'degisiklik-yonetimi.talep-ac'),
    ('planlama_muduru', 'degisiklik-yonetimi.yayinla'),
    ('planlama_proje', 'sayfa.degisiklik-yonetimi'),
    ('planlama_proje', 'degisiklik-yonetimi.ccb-planlama'),
    ('planlama_proje', 'degisiklik-yonetimi.emir-ac'),
    ('planlama_proje', 'degisiklik-yonetimi.musteri-onayi'),
    ('planlama_proje', 'degisiklik-yonetimi.revizyon-hazirla'),
    ('planlama_proje', 'degisiklik-yonetimi.siniflandir'),
    ('planlama_proje', 'degisiklik-yonetimi.talep-ac'),
    ('uretim_muduru', 'sayfa.degisiklik-yonetimi'),
    ('uretim_muduru', 'degisiklik-yonetimi.ccb-uretim'),
    ('uretim_muduru', 'degisiklik-yonetimi.ecn-teyit-uretim'),
    ('kalite', 'sayfa.degisiklik-yonetimi'),
    ('kalite', 'degisiklik-yonetimi.ccb-kalite'),
    ('kalite', 'degisiklik-yonetimi.ecn-teyit-kalite'),
    ('kalite', 'degisiklik-yonetimi.fai-onayla'),
    ('kalite', 'degisiklik-yonetimi.kapat'),
    ('kalite', 'degisiklik-yonetimi.mrb-karar'),
    ('kalite', 'degisiklik-yonetimi.talep-ac'),
    ('tasarim', 'sayfa.degisiklik-yonetimi'),
    ('tasarim', 'degisiklik-yonetimi.ccb-tasarim'),
    ('cam', 'sayfa.degisiklik-yonetimi'),
    ('cam', 'degisiklik-yonetimi.talep-ac'),
    ('proses_muhendisi', 'degisiklik-yonetimi.emir-ac'),
    ('proses_muhendisi', 'degisiklik-yonetimi.siniflandir'),
    ('takimhane_operatoru', 'sayfa.degisiklik-yonetimi'),
    ('takimhane_operatoru', 'degisiklik-yonetimi.ecn-teyit-takimhane'),
    ('satin_alma', 'sayfa.degisiklik-yonetimi'),
    ('satin_alma', 'degisiklik-yonetimi.ecn-teyit-satin-alma'),
    ('depo', 'sayfa.degisiklik-yonetimi'),
    ('depo', 'degisiklik-yonetimi.ecn-teyit-depo'),
    ('tasarim', 'sayfa.bildirim-merkezi'),
    ('tasarim', 'sayfa.formlar'),
    ('tasarim', 'formlar.oku'),
    ('tasarim', 'formlar.doldur'),
    ('tasarim', 'ik.bordro-gordum'),
    ('tasarim', 'ik.izin-talep'),
    ('tasarim', 'sayfa.ik-islemlerim'),
    ('tasarim', 'sayfa.imza-yetkileri'),
    ('tasarim', 'mesaj.oku'),
    ('tasarim', 'mesaj.yaz'),
    ('tasarim', 'sayfa.mesaj'),
    ('tasarim', 'sayfa.ortak-dosyalar'),
    ('tasarim', 'sayfa.profil')
  ) AS m (kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
