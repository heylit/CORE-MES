-- 4129-3: toplantıya bağlı çizimin üzerine konan işaret ve not (raptiye, ok, daire, serbest çizgi, yazı). İşaret çizim dosyasını
-- değiştirmez; koordinat ve biçim `isaret` içindedir, kuralları uygulama ve sözleşme denetler. 3B işaret (4129-4) aynı tabloda tutulur:
-- PDF işaretinde sayfa ve isaret dolu, 3B'de `uc_boyut` (nokta, yüzey yönü, kamera, özellik) dolu olur; böylece 4129-4 göç istemez.
-- `olcu`, notun bağlandığı okunan ölçüdür (etiket ve değer, notla birlikte saklanır; PDF tanısı sunucuya yazılmaz).
-- Yalnız ekleme: yeni tablo. İşaretli çizim bağı silinemez (yabancı anahtar; uygulama önce işaretlerin silinmesini ister).
ALTER TABLE toplantilar_cizim ADD CONSTRAINT toplantilar_cizim_id_toplanti UNIQUE (id, toplanti_id);

CREATE TABLE toplantilar_isaret (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  toplanti_id int NOT NULL CONSTRAINT toplantilar_isaret_toplanti REFERENCES toplantilar_toplanti (id),
  cizim_id int NOT NULL,
  tur text NOT NULL CONSTRAINT toplantilar_isaret_tur CHECK (tur IN ('raptiye', 'ok', 'daire', 'cizgi', 'yazi')),
  sayfa int CONSTRAINT toplantilar_isaret_sayfa_pozitif CHECK (sayfa >= 1),
  isaret jsonb CONSTRAINT toplantilar_isaret_isaret_nesne CHECK (jsonb_typeof(isaret) = 'object'),
  uc_boyut jsonb CONSTRAINT toplantilar_isaret_uc_boyut_nesne CHECK (jsonb_typeof(uc_boyut) = 'object'),
  not_metni text CONSTRAINT toplantilar_isaret_not_bicim CHECK (length(not_metni) BETWEEN 1 AND 1000),
  olcu jsonb CONSTRAINT toplantilar_isaret_olcu_nesne CHECK (jsonb_typeof(olcu) = 'object'),
  yazan_kisi_id int NOT NULL CONSTRAINT toplantilar_isaret_yazan REFERENCES kisi (id),
  yazildi timestamptz NOT NULL DEFAULT now(),
  surum int NOT NULL DEFAULT 1 CONSTRAINT toplantilar_isaret_surum_pozitif CHECK (surum >= 1),
  CONSTRAINT toplantilar_isaret_pdf_ya_da_3b CHECK (
    (sayfa IS NOT NULL AND isaret IS NOT NULL AND uc_boyut IS NULL)
    OR (sayfa IS NULL AND isaret IS NULL AND uc_boyut IS NOT NULL AND tur = 'raptiye')
  ),
  -- Toplantı ve çizim bağı aynı toplantıdandır.
  CONSTRAINT toplantilar_isaret_cizim_toplanti FOREIGN KEY (cizim_id, toplanti_id) REFERENCES toplantilar_cizim (id, toplanti_id)
);
CREATE INDEX toplantilar_isaret_cizim_idx ON toplantilar_isaret (cizim_id, id);
CREATE INDEX toplantilar_isaret_toplanti_idx ON toplantilar_isaret (toplanti_id);
