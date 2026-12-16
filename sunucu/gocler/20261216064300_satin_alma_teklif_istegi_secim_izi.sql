-- 4508 D6 (4513 b): onaylı olmayan ya da değerlendirmesi olmayan firmaya teklif istenebilir; isteği ekleyen kişi, zaman ve o anki durum
-- istek satırında iz olarak kalır. Onaylı firmada ve eski isteklerde iz boştur; üçü birlikte dolu ya da birlikte boştur.
ALTER TABLE satin_alma_teklif_istegi
  ADD COLUMN secim_durumu text,
  ADD COLUMN secen_kisi_id int REFERENCES kisi,
  ADD COLUMN secim_zamani timestamptz,
  ADD CONSTRAINT satin_alma_teklif_istegi_secim_izi CHECK (
    (secim_durumu IS NULL AND secen_kisi_id IS NULL AND secim_zamani IS NULL)
    OR (secim_durumu IS NOT NULL AND btrim(secim_durumu) <> '' AND secen_kisi_id IS NOT NULL AND secim_zamani IS NOT NULL));
