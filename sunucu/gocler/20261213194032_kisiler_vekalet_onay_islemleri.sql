-- 4456 a (kullanıcı 13.12 17:57Z; 4455 yetki ve göç a 19:15Z): vekalet onay işlemi bazındadır. Kısıt satın alma onayından
-- on üç onay işlemine genişler; var olan satırlar değişmez (hepsi satın alma onayı). Hangi onayın devredilebildiğini kod seçer.
ALTER TABLE kisi_vekaleti DROP CONSTRAINT kisi_vekaleti_islem;
ALTER TABLE kisi_vekaleti ADD CONSTRAINT kisi_vekaleti_islem CHECK (islem IN (
  'satin-alma.onayla', 'malzemeler.onayla', 'siparisler.onayla', 'siparisler.iskonto-onayla', 'siparisler.termin-onayla', 'ik.izin-onay',
  'projeler.gorev-kontrol', 'plan.canliya-al', 'rota.onayla', 'formlar.onayla', 'kalite-merkezi.onayla', 'finans.onay', 'stok.sayim-onayla'));
