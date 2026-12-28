-- Beklemedeki emrin SmartES'te pasife alınan işi: bekletme kalkınca yalnız CORE'un bekletme için kapattığı iş açılır; kişinin kapattığı ayırt edilir.
CREATE TABLE smartes_bekletme (
  is_emri_id int PRIMARY KEY CONSTRAINT smartes_bekletme_giden REFERENCES smartes_giden (is_emri_id) ON DELETE CASCADE,
  -- Pasife alma çağrısından önce yazılır: cevabı gelmeyen çağrı SmartES'te işlemiş olabilir. Boşsa çağrı atılmadı, yalnız neden durur.
  kapatti timestamptz,
  hata text CONSTRAINT smartes_bekletme_hata CHECK (btrim(hata) <> '' AND length(hata) <= 2000),
  ardisik_hata int NOT NULL DEFAULT 0 CONSTRAINT smartes_bekletme_ardisik_hata CHECK (ardisik_hata >= 0),
  sonraki_deneme timestamptz,
  CONSTRAINT smartes_bekletme_butun CHECK ((hata IS NULL) = (sonraki_deneme IS NULL)),
  CONSTRAINT smartes_bekletme_dolu CHECK (kapatti IS NOT NULL OR hata IS NOT NULL)
);
