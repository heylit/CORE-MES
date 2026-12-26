-- Fason adım plan yerleşimine yazılmaz; son adımı fason olan emrin bitişi, planın hesapladığı firmadan dönüştür ve canlıda ondan okunur.
-- izi: dönüşün dayandığı öncüller, firma, gün sayısı ve siparişteki gün; bugünkünden farklıysa satır okunmaz. cikis: firmaya ilk çıkış.
CREATE TABLE plan_fason_donusu (
  is_emri_id int NOT NULL,
  onculler int[] NOT NULL,
  izi text NOT NULL,
  cikis timestamptz NOT NULL,
  donus timestamptz NOT NULL,
  CONSTRAINT plan_fason_donusu_tekil PRIMARY KEY (is_emri_id),
  CONSTRAINT plan_fason_donusu_is_emri FOREIGN KEY (is_emri_id) REFERENCES uretim_emirleri_is_emri (id) ON DELETE CASCADE,
  CONSTRAINT plan_fason_donusu_izi_dolu CHECK (btrim(izi) <> ''),
  CONSTRAINT plan_fason_donusu_sirasi CHECK (donus >= cikis)
);

CREATE TABLE plan_senaryo_fason_donusu (
  senaryo_id int NOT NULL,
  is_emri_id int NOT NULL,
  onculler int[] NOT NULL,
  izi text NOT NULL,
  cikis timestamptz NOT NULL,
  donus timestamptz NOT NULL,
  CONSTRAINT plan_senaryo_fason_donusu_tekil PRIMARY KEY (senaryo_id, is_emri_id),
  CONSTRAINT plan_senaryo_fason_donusu_senaryo FOREIGN KEY (senaryo_id) REFERENCES plan_senaryosu (id),
  CONSTRAINT plan_senaryo_fason_donusu_is_emri FOREIGN KEY (is_emri_id) REFERENCES uretim_emirleri_is_emri (id) ON DELETE CASCADE,
  CONSTRAINT plan_senaryo_fason_donusu_izi_dolu CHECK (btrim(izi) <> ''),
  CONSTRAINT plan_senaryo_fason_donusu_sirasi CHECK (donus >= cikis)
);
