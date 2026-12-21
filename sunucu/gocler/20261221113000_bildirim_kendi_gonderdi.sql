-- 4663: onay yetkisi olan gönderen kendi kaydını Onaylar'da görür; satırı haber değildir (zil, e-posta, telefon yok), ötekilerle birlikte kapanır.
ALTER TABLE bildirim_kaydi ADD COLUMN kendi_gonderdi boolean NOT NULL DEFAULT false;

-- Aynı kayıt yeniden onaya gönderilince gönderende ikinci açık satır açılmaz.
CREATE UNIQUE INDEX bildirim_kaydi_kendi_acik_tekil ON bildirim_kaydi (kisi_id, tekil_anahtar)
  WHERE kendi_gonderdi AND yapildi IS NULL AND arsivlendi IS NULL AND tekil_anahtar IS NOT NULL;
