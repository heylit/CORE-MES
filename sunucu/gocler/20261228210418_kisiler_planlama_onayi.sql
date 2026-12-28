-- 5450: talebin 1. onayını Planlama Müdürü verir; izne çıkınca vekili de verebilir.
INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'satin-alma.planlama-onayi' FROM rol WHERE kod = 'planlama_muduru'
ON CONFLICT (rol_id, islem) DO NOTHING;
ALTER TABLE kisi_vekaleti DROP CONSTRAINT kisi_vekaleti_islem;
ALTER TABLE kisi_vekaleti ADD CONSTRAINT kisi_vekaleti_islem CHECK (islem IN (
  'satin-alma.onayla', 'malzemeler.onayla', 'siparisler.onayla', 'siparisler.iskonto-onayla', 'siparisler.termin-onayla', 'ik.izin-onay',
  'projeler.gorev-kontrol', 'plan.canliya-al', 'rota.onayla', 'formlar.onayla', 'kalite-merkezi.onayla', 'finans.onay', 'stok.sayim-onayla',
  'belge-merkezi.yonetim-yayimla', 'satin-alma.planlama-onayi'));
