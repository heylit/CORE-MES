-- 4174: Logo'da açılmış satış siparişi CORE'a alınınca bağı bu sıraya "gönderildi" olarak yazılır; teklifi yoktur. Yalnız genişletir:
-- var olan satırlar değişmez (hepsi teklifli, logodan_alindi false). Alınan satır Logo'ya hiç gitmez ve aynı Logo kaydı ikinci kez alınmaz.
ALTER TABLE siparisler_logo_gonderim
  ALTER COLUMN teklif_id DROP NOT NULL,
  ALTER COLUMN surum_no DROP NOT NULL,
  ADD COLUMN logodan_alindi boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT siparisler_logo_gonderim_teklifli CHECK (logodan_alindi OR (teklif_id IS NOT NULL AND surum_no IS NOT NULL)),
  ADD CONSTRAINT siparisler_logo_gonderim_alinan CHECK (
    NOT logodan_alindi OR (tur = 'siparis' AND teklif_id IS NULL AND surum_no IS NULL AND durum = 'gonderildi')
  );
CREATE UNIQUE INDEX siparisler_logo_gonderim_alinan_kayit ON siparisler_logo_gonderim (logo_kayit_no) WHERE logodan_alindi;
CREATE UNIQUE INDEX siparisler_logo_gonderim_alinan_siparis ON siparisler_logo_gonderim (siparis_id) WHERE logodan_alindi;
