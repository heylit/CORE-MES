-- 4184 (karar 2 a, 3 a): çizim revizyonunun üstünde bölümlerin katmanları. Kök dosya değişmez; işaret ve örtü öğeleri katmanda durur,
-- örtü yalnız satın alma katmanında olur ve dışa verilirken düzleşir. Yalnız ekleme: yeni tablo, var olan satıra dokunulmaz.
-- Katman silinmez, `kaldirildi` ile listeden çıkar (kim, ne zaman kaldırdı izi kalır). Öğe listesi sözleşme şemasından geçer; burada
-- yalnız dizi biçimi ve üst sınır denetlenir.
CREATE TABLE belge_merkezi_katman (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  belge_id int NOT NULL,
  revizyon_id int NOT NULL,
  ad text NOT NULL CONSTRAINT belge_merkezi_katman_ad CHECK (btrim(ad) <> '' AND length(ad) <= 80),
  bolum text NOT NULL CONSTRAINT belge_merkezi_katman_bolum CHECK (bolum IN ('kalite', 'satin-alma', 'uretim', 'teklif', 'cizim')),
  tur text NOT NULL CONSTRAINT belge_merkezi_katman_tur CHECK (tur IN ('isaret', 'ortu')),
  ogeler jsonb NOT NULL DEFAULT '[]'
    CONSTRAINT belge_merkezi_katman_ogeler CHECK (jsonb_typeof(ogeler) = 'array' AND jsonb_array_length(ogeler) <= 500),
  acan_kisi_id int NOT NULL CONSTRAINT belge_merkezi_katman_acan REFERENCES kisi (id),
  acildi timestamptz NOT NULL DEFAULT now(),
  guncelleyen_kisi_id int CONSTRAINT belge_merkezi_katman_guncelleyen REFERENCES kisi (id),
  guncellendi timestamptz,
  kaldiran_kisi_id int CONSTRAINT belge_merkezi_katman_kaldiran REFERENCES kisi (id),
  kaldirildi timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT belge_merkezi_katman_surum CHECK (surum >= 1),
  CONSTRAINT belge_merkezi_katman_revizyon FOREIGN KEY (revizyon_id, belge_id) REFERENCES belge_merkezi_revizyon (id, belge_id),
  -- Örtü (silme) yalnız satın almanın katmanıdır (karar 3 a).
  CONSTRAINT belge_merkezi_katman_ortu_satin_alma CHECK (tur = 'isaret' OR bolum = 'satin-alma'),
  CONSTRAINT belge_merkezi_katman_kaldirma_butun CHECK ((kaldiran_kisi_id IS NULL) = (kaldirildi IS NULL))
);
-- Aynı revizyonda aynı bölümün iki etkin katmanı aynı adı taşımaz (panelde ayırt edilsin).
CREATE UNIQUE INDEX belge_merkezi_katman_ad_tekil ON belge_merkezi_katman (revizyon_id, bolum, lower(translate(ad, 'IİıŞĞÜÖÇ', 'iiişğüöç'))) WHERE kaldirildi IS NULL;
CREATE INDEX belge_merkezi_katman_revizyon_idx ON belge_merkezi_katman (revizyon_id, id);
