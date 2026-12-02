-- 4129-2: toplantıya ya da gündem maddesine Çizim Merkezi'nden teknik resim (PDF) veya 3B model bağlanır. Bağ, bağlandığı andaki
-- yayındaki revizyondur: sonra yeni revizyon yayınlansa da toplantıda konuşulan revizyon kalır. Ad, revizyon kodu ve dosya türü
-- tutanak bilgisi olarak bağlanırken yazılır (Çizim Merkezi'nde ad sonradan değişse de toplantıda konuşulan ad görünür).
-- Yalnız ekleme: yeni tablo; var olan satır değişmez. Bağ tutanak açıkken kaldırılabilir (uygulama denetler).
CREATE TABLE toplantilar_cizim (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  toplanti_id int NOT NULL CONSTRAINT toplantilar_cizim_toplanti REFERENCES toplantilar_toplanti (id),
  gundem_sira int CONSTRAINT toplantilar_cizim_gundem_sira_pozitif CHECK (gundem_sira >= 1),
  belge_id int NOT NULL,
  revizyon_id int NOT NULL,
  ad text NOT NULL CONSTRAINT toplantilar_cizim_ad_bicim CHECK (length(ad) BETWEEN 1 AND 300),
  rev_kodu text CONSTRAINT toplantilar_cizim_rev_kodu_bicim CHECK (length(rev_kodu) BETWEEN 1 AND 40),
  dosya_turu text NOT NULL CONSTRAINT toplantilar_cizim_dosya_turu CHECK (dosya_turu IN ('pdf', 'step', 'iges', 'stl')),
  ekleyen_kisi_id int NOT NULL CONSTRAINT toplantilar_cizim_ekleyen REFERENCES kisi (id),
  eklendi timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT toplantilar_cizim_revizyon FOREIGN KEY (revizyon_id, belge_id) REFERENCES belge_merkezi_revizyon (id, belge_id),
  CONSTRAINT toplantilar_cizim_tekil UNIQUE NULLS NOT DISTINCT (toplanti_id, gundem_sira, revizyon_id)
);
CREATE INDEX toplantilar_cizim_toplanti_idx ON toplantilar_cizim (toplanti_id, id);
CREATE INDEX toplantilar_cizim_revizyon_idx ON toplantilar_cizim (revizyon_id);
