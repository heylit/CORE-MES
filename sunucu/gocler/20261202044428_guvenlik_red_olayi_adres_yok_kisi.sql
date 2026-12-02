-- 4119 N2 (kullanıcı kararı 02.12 04:42, "Göç yazılsın"): var olmayan adrese gelen oturumlu istek kişisiyle yazılır; adres
-- taraması yalnız kişisiz satırı sayar, eski bağlantıya tıklayan çalışanın cihazı engellenmez. Yalnız kısıt genişler:
-- "adres-yok" satırı kişili ya da kişisiz olabilir; mevcut satırlar değişmez, veri silinmez.
ALTER TABLE guvenlik_red_olayi DROP CONSTRAINT guvenlik_red_olayi_kisi_nedene_uygun;
ALTER TABLE guvenlik_red_olayi ADD CONSTRAINT guvenlik_red_olayi_kisi_nedene_uygun CHECK (
  neden = 'adres-yok'
  OR (kisi_id IS NULL) = (neden = 'oturum-yok')
);
