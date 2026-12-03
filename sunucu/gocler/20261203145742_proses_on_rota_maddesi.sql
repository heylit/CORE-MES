-- eBOM madde listesi (4187 a): parçanın resim notlarından çıkan satırlar (malzeme, uyarı, dış operasyon, markalama, kalite) Excel'deki
-- 15 sütunla tutulur. Operasyon değildir: matris sayıları operasyonlardan kalır. Yalnız ekler: yeni boş tablo; var olan satır değişmez.
CREATE TABLE proses_on_rota_maddesi (
  on_rota_id int NOT NULL REFERENCES proses_on_rota ON DELETE CASCADE,
  madde_no int NOT NULL CONSTRAINT proses_on_rota_maddesi_madde_no CHECK (madde_no BETWEEN 1 AND 9999),
  kritiklik int CONSTRAINT proses_on_rota_maddesi_kritiklik CHECK (kritiklik BETWEEN 1 AND 99),
  tur text CONSTRAINT proses_on_rota_maddesi_tur CHECK (btrim(tur) = tur AND char_length(tur) BETWEEN 1 AND 120),
  aciklama text NOT NULL CONSTRAINT proses_on_rota_maddesi_aciklama CHECK (btrim(aciklama) = aciklama AND char_length(aciklama) BETWEEN 1 AND 2000),
  islem_turu text CONSTRAINT proses_on_rota_maddesi_islem_turu CHECK (btrim(islem_turu) = islem_turu AND char_length(islem_turu) BETWEEN 1 AND 120),
  islem text CONSTRAINT proses_on_rota_maddesi_islem CHECK (btrim(islem) = islem AND char_length(islem) BETWEEN 1 AND 200),
  adet numeric(14, 3) CONSTRAINT proses_on_rota_maddesi_adet CHECK (adet > 0),
  stok_olculeri text CONSTRAINT proses_on_rota_maddesi_stok_olculeri CHECK (btrim(stok_olculeri) = stok_olculeri AND char_length(stok_olculeri) BETWEEN 1 AND 120),
  operasyon text CONSTRAINT proses_on_rota_maddesi_operasyon CHECK (btrim(operasyon) = operasyon AND char_length(operasyon) BETWEEN 1 AND 200),
  ayar_dk numeric(10, 2) CONSTRAINT proses_on_rota_maddesi_ayar_dk CHECK (ayar_dk >= 0),
  islem_dk numeric(10, 2) CONSTRAINT proses_on_rota_maddesi_islem_dk CHECK (islem_dk >= 0),
  notlar text CONSTRAINT proses_on_rota_maddesi_notlar CHECK (btrim(notlar) = notlar AND char_length(notlar) BETWEEN 1 AND 1000),
  tezgah text CONSTRAINT proses_on_rota_maddesi_tezgah CHECK (btrim(tezgah) = tezgah AND char_length(tezgah) BETWEEN 1 AND 120),
  standart text CONSTRAINT proses_on_rota_maddesi_standart CHECK (btrim(standart) = standart AND char_length(standart) BETWEEN 1 AND 500),
  talimat text CONSTRAINT proses_on_rota_maddesi_talimat CHECK (btrim(talimat) = talimat AND char_length(talimat) BETWEEN 1 AND 2000),
  PRIMARY KEY (on_rota_id, madde_no)
);
