-- 4119 dilim 4 (kullanıcı kararı 02.12 04:43, madde C): toplu silme ya da dosya indirme ve olağandışı okuma hacmi alarm açar.
-- Alarm defterine iki sinyal eklenir; ikisinin kaynağı kişidir. Yalnız izin verilen değer listesi genişler: mevcut satırlar
-- değişmez, veri silinmez.
ALTER TABLE guvenlik_alarmi DROP CONSTRAINT guvenlik_alarmi_sinyal_gecerli;
ALTER TABLE guvenlik_alarmi ADD CONSTRAINT guvenlik_alarmi_sinyal_gecerli
  CHECK (sinyal IN ('hatali-giris-serisi', 'yayilan-deneme', 'cok-oturum', 'hedefli-hesap', 'hesap-kilidi', 'yetki-reddi-serisi', 'adres-taramasi',
                    'yetki-degisimi', 'toplu-islem', 'okuma-hacmi'));
ALTER TABLE guvenlik_alarmi DROP CONSTRAINT guvenlik_alarmi_kaynak_sinyale_uygun;
ALTER TABLE guvenlik_alarmi ADD CONSTRAINT guvenlik_alarmi_kaynak_sinyale_uygun CHECK (
  (sinyal = 'hatali-giris-serisi' AND kullanici_adi IS NOT NULL)
  OR (sinyal = 'yayilan-deneme' AND ip IS NOT NULL)
  OR (sinyal = 'cok-oturum' AND kisi_id IS NOT NULL)
  OR (sinyal = 'hedefli-hesap' AND kullanici_adi IS NOT NULL)
  OR (sinyal = 'hesap-kilidi' AND kullanici_adi IS NOT NULL)
  OR (sinyal = 'yetki-reddi-serisi' AND kisi_id IS NOT NULL)
  OR (sinyal = 'adres-taramasi' AND ip IS NOT NULL)
  OR (sinyal = 'yetki-degisimi' AND kisi_id IS NOT NULL)
  OR (sinyal = 'toplu-islem' AND kisi_id IS NOT NULL)
  OR (sinyal = 'okuma-hacmi' AND kisi_id IS NOT NULL)
);
