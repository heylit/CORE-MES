-- 4206 D1b (G4, karar 04.12 düzen A ve bölüm 4): PPAP dosyasında pakete girecek kaynak seçimi. Öğe 7'de tek kontrol planı yayını,
-- öğe 9'da bir ya da birkaç numune. Seçim yoksa satır yoktur (7'de okumada son yayın kullanılır). Kaynaklar yalnız eklenir; seçim onları
-- kilitlemez. Seçim değişince dosyanın sürümü önce artar, sonra o öğenin satırları silinip yazılır (tek işlem).
-- Yalnız yeni boş tablo; var olan hiçbir satır değişmez.

CREATE TABLE kalite_merkezi_ppap_secimi (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dosya_id int NOT NULL CONSTRAINT kalite_merkezi_ppap_secimi_dosya REFERENCES kalite_merkezi_ppap_dosyasi (id) ON DELETE CASCADE,
  oge smallint NOT NULL CONSTRAINT kalite_merkezi_ppap_secimi_oge CHECK (oge IN (7, 9)),
  yayin_malzeme_no int,
  yayin_revizyon int,
  numune_id bigint CONSTRAINT kalite_merkezi_ppap_secimi_numune REFERENCES kalite_merkezi_numune (id),
  secen_id int NOT NULL CONSTRAINT kalite_merkezi_ppap_secimi_secen REFERENCES kisi (id),
  secildi timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kalite_merkezi_ppap_secimi_yayin FOREIGN KEY (yayin_malzeme_no, yayin_revizyon)
    REFERENCES kalite_merkezi_kontrol_plani_yayin (malzeme_no, revizyon),
  CONSTRAINT kalite_merkezi_ppap_secimi_tur CHECK (
    (oge = 7 AND yayin_malzeme_no IS NOT NULL AND yayin_revizyon IS NOT NULL AND numune_id IS NULL)
    OR (oge = 9 AND yayin_malzeme_no IS NULL AND yayin_revizyon IS NULL AND numune_id IS NOT NULL)
  )
);
CREATE UNIQUE INDEX kalite_merkezi_ppap_secimi_yayin_tek ON kalite_merkezi_ppap_secimi (dosya_id, yayin_malzeme_no, yayin_revizyon)
  WHERE oge = 7;
CREATE UNIQUE INDEX kalite_merkezi_ppap_secimi_numune_tek ON kalite_merkezi_ppap_secimi (dosya_id, numune_id) WHERE oge = 9;
-- Öğe 7'de dosya başına tek yayın.
CREATE UNIQUE INDEX kalite_merkezi_ppap_secimi_yayin_bir ON kalite_merkezi_ppap_secimi (dosya_id) WHERE oge = 7;
CREATE INDEX kalite_merkezi_ppap_secimi_dosya_idx ON kalite_merkezi_ppap_secimi (dosya_id, oge);
CREATE INDEX kalite_merkezi_ppap_secimi_secen_idx ON kalite_merkezi_ppap_secimi (secen_id);
CREATE INDEX kalite_merkezi_ppap_secimi_numune_idx ON kalite_merkezi_ppap_secimi (numune_id);
CREATE INDEX kalite_merkezi_ppap_secimi_yayin_idx ON kalite_merkezi_ppap_secimi (yayin_malzeme_no, yayin_revizyon);
