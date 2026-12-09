-- 4282 (kullanıcı kararı 08.12): partilere bölmede emrin bütün adedi partilere dağıtılır; ana emir üretmez, partilerin üst kaydı olur.
-- Üst kaydın açık adımları çalışmaz (terminal, SmartES, plan onu almaz); adedi 0 olabilir (başlamış emirde ürettiği adet kalır).
-- Yalnız genişletme: eski satırlar üst kayıt değildir, adet kısıtı onlar için aynen kalır.
ALTER TABLE uretim_emri
  ADD COLUMN ust_kayit boolean NOT NULL DEFAULT false,
  DROP CONSTRAINT uretim_emri_adet_pozitif,
  ADD CONSTRAINT uretim_emri_adet_pozitif CHECK (adet > 0 OR (ust_kayit AND adet = 0));
