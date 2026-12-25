-- 4886 D4a (Soru Merkezi, 24.12.2026 04:25Z): prosedür ve talimatı müdürler ve kalite hazırlar, yalnız Genel Müdür Yardımcısı (vekâlet varsa vekili)
-- yayımlar; formları okuyan her rol yayımlananı okur. Yalnız sistem rollerine satır ekler ve vekâlet listesine yayımlamayı katar.
-- Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır: yanlış yazılan satır sessizce düşmez.
INSERT INTO rol_islemi (rol_id, islem)
SELECT rol_id, 'belge-merkezi.yonetim-oku' FROM rol_islemi WHERE islem = 'formlar.oku'
UNION ALL
SELECT (SELECT id FROM rol WHERE kod = m.kod), 'belge-merkezi.yonetim-yaz'
  FROM (VALUES ('genel_mudur'), ('genel_mudur_yardimcisi'), ('kalite'), ('mudur'), ('planlama_muduru'), ('satin_alma_muduru'), ('uretim_muduru')) AS m (kod)
UNION ALL
SELECT (SELECT id FROM rol WHERE kod = 'genel_mudur_yardimcisi'), 'belge-merkezi.yonetim-yayimla'
ON CONFLICT (rol_id, islem) DO NOTHING;

ALTER TABLE kisi_vekaleti DROP CONSTRAINT kisi_vekaleti_islem;
ALTER TABLE kisi_vekaleti ADD CONSTRAINT kisi_vekaleti_islem CHECK (islem IN (
  'satin-alma.onayla', 'malzemeler.onayla', 'siparisler.onayla', 'siparisler.iskonto-onayla', 'siparisler.termin-onayla', 'ik.izin-onay',
  'projeler.gorev-kontrol', 'plan.canliya-al', 'rota.onayla', 'formlar.onayla', 'kalite-merkezi.onayla', 'finans.onay', 'stok.sayim-onayla',
  'belge-merkezi.yonetim-yayimla'));
