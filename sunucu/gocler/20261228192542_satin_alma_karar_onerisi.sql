-- Onaylayan, seçimin yapıldığı andaki öneriyi görür: sonradan yeniden hesaplanan öneri kısmi onayda nakliye payıyla değişirdi.
CREATE TABLE satin_alma_karar_onerisi (
  talep_id uuid NOT NULL REFERENCES satin_alma_karar ON DELETE CASCADE,
  kalem_id uuid NOT NULL,
  teklif_id uuid NOT NULL,
  PRIMARY KEY (talep_id, kalem_id),
  CONSTRAINT satin_alma_karar_onerisi_kalem FOREIGN KEY (talep_id, kalem_id) REFERENCES satin_alma_talep_kalemi ON DELETE CASCADE,
  CONSTRAINT satin_alma_karar_onerisi_teklif FOREIGN KEY (talep_id, teklif_id) REFERENCES satin_alma_teklif ON DELETE CASCADE
);
