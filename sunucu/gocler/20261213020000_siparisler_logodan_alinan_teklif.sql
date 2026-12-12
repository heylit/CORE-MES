-- 4422 D4: Logo'da açılmış satış teklifi CORE'a otomatik alınınca bağı teklif sırasına "gönderildi, Logo'dan alındı" olarak yazılır.
-- Yalnız genişletir: var olan satırların hepsi sipariş (teklifsiz) ya da logodan_alindi false; hiçbir satır değişmez.
-- Teklif ve siparişin Logo kayıt numaraları ayrı Logo tablolarından gelir (satış teklifi firma tablosu, sipariş dönem tablosu), çakışabilir:
-- aynı Logo kaydının ikinci kez alınmaması tür başınadır.
ALTER TABLE siparisler_logo_gonderim DROP CONSTRAINT siparisler_logo_gonderim_alinan;
ALTER TABLE siparisler_logo_gonderim ADD CONSTRAINT siparisler_logo_gonderim_alinan CHECK (
  NOT logodan_alindi OR (durum = 'gonderildi' AND (
    (tur = 'siparis' AND teklif_id IS NULL AND surum_no IS NULL)
    OR (tur = 'teklif' AND teklif_id IS NOT NULL AND surum_no IS NOT NULL)
  ))
);
DROP INDEX siparisler_logo_gonderim_alinan_kayit;
CREATE UNIQUE INDEX siparisler_logo_gonderim_alinan_kayit ON siparisler_logo_gonderim (tur, logo_kayit_no) WHERE logodan_alindi;
