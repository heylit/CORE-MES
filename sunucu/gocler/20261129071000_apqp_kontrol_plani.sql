-- Kontrol planı tablosu (3848-3, APQP alt aracı): resmin (revizyonun) aşaması (prototip, ön seri, seri) ve balon başına tepki planı.
-- Kontrol planının öteki sütunları var olan balon, grup ve numune planından okunur, burada tutulmaz. Revizyon geçişinde numarayla kopyalanır.
-- Yalnız yeni tablo ve resme boş olabilen aşama ile varsayılanlı sürüm sütunu eklenir; var olan satır silinmez ya da dönüştürülmez.

ALTER TABLE kalite_merkezi_resim
  ADD COLUMN kontrol_asamasi text CONSTRAINT kalite_merkezi_resim_kontrol_asamasi CHECK (kontrol_asamasi IS NULL OR kontrol_asamasi IN ('prototip', 'on_seri', 'seri')),
  ADD COLUMN kontrol_tablosu_surum int NOT NULL DEFAULT 1 CONSTRAINT kalite_merkezi_resim_kontrol_tablosu_surum CHECK (kontrol_tablosu_surum >= 1);

-- Satır yalnız tepki yazılıyken durur: boşalınca satır silinir.
CREATE TABLE kalite_merkezi_tepki_plani (
  balon_id int PRIMARY KEY CONSTRAINT kalite_merkezi_tepki_plani_balon REFERENCES kalite_merkezi_balon (id),
  tepki text NOT NULL CONSTRAINT kalite_merkezi_tepki_plani_tepki CHECK (length(btrim(tepki)) BETWEEN 1 AND 300),
  guncelleyen_id int NOT NULL REFERENCES kisi,
  guncellendi timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kalite_merkezi_tepki_plani_guncelleyen_idx ON kalite_merkezi_tepki_plani (guncelleyen_id);
