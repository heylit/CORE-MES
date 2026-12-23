-- Logo carisinin CRM satış müşterisi bağı var mı (4764): teklifte müşteri aranırken her harfte yardımcıya sorulmasın diye saklanır.
-- Satırı olmayan kodun durumu bilinmiyor demektir; "yok" ancak okunmuş caride yazılır. Logo'ya yazmaz, yalnız okunur.
-- Geri alma: önce logo_liste_okuma'daki 'cari-crm' satırı silinir, sonra kısıt daraltılır ve tablo düşürülür.
CREATE TABLE logo_cari_crm (
  kod text PRIMARY KEY CONSTRAINT logo_cari_crm_kod CHECK (btrim(kod) <> '' AND length(kod) <= 64),
  crm boolean NOT NULL,
  son_okuma timestamptz NOT NULL
);

ALTER TABLE logo_liste_okuma DROP CONSTRAINT logo_liste_okuma_liste;
ALTER TABLE logo_liste_okuma ADD CONSTRAINT logo_liste_okuma_liste CHECK (liste IN ('cari', 'ambar', 'malzeme', 'cari-crm'));
