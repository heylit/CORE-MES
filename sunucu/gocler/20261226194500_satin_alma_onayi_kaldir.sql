-- 5124: talep onayı kaldırılıp talep yeniden düzenlenebilir. İki sütun da boş gelir, var olan satır yazılmaz.
-- Kaldırma ve ardından yapılan her içerik kaydı deftere 'ret' satırı olarak girer: eski sürüm bunu ret okur, talep sahibinde düzeltilir.
-- 'duzenleme' satırının kişisi yeniden onayda talep eden sayılır. İkisi de kişinin kendi yetkisiyle yazılır, vekaletle yazılmaz.
ALTER TABLE satin_alma_talep_onayi ADD COLUMN onay_kaldirma text;
ALTER TABLE satin_alma_talep_onayi ADD CONSTRAINT satin_alma_talep_onayi_kaldirma CHECK (
  onay_kaldirma IS NULL OR (onay_kaldirma IN ('kaldirma', 'duzenleme') AND tur = 'ret'));
ALTER TABLE satin_alma_talep_onayi ADD CONSTRAINT satin_alma_talep_onayi_kaldirma_vekaletsiz CHECK (
  onay_kaldirma IS NULL OR vekalet_id IS NULL);
-- Teklif alındıktan sonra talep değişti: 'fiyat' satırın fiyatı yenilenmeden ya da geçerli denmeden seçilemez, 'termin' yalnız uyarıdır.
ALTER TABLE satin_alma_teklif_satiri ADD COLUMN talep_degisimi text;
ALTER TABLE satin_alma_teklif_satiri ADD CONSTRAINT satin_alma_teklif_satiri_talep_degisimi CHECK (talep_degisimi IN ('fiyat', 'termin'));
