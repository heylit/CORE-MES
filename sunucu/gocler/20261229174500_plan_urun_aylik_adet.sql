-- 5548: planlamacının ürün başına elle yazdığı aylık plan adedi. Yalnız ekleme: iki yeni tablo, var olan tabloya ve veriye dokunmaz.
-- Sürüm ay satırlarından ayrı durur: plan kaldırılıp yeniden yazılınca eski sürümle ezilemez. Ay satırı olmayan plan kartın iptalini engellemez.
CREATE TABLE plan_urun_plani (
  malzeme_no int CONSTRAINT plan_urun_plani_tekil PRIMARY KEY
    CONSTRAINT plan_urun_plani_malzeme REFERENCES malzeme_katalog_karti (no) ON DELETE CASCADE,
  surum int NOT NULL DEFAULT 1 CONSTRAINT plan_urun_plani_surum CHECK (surum >= 1),
  yazan_kisi_id int NOT NULL CONSTRAINT plan_urun_plani_yazan REFERENCES kisi (id),
  yazildi timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE plan_urun_aylik_adet (
  malzeme_no int NOT NULL CONSTRAINT plan_urun_aylik_adet_plan REFERENCES plan_urun_plani (malzeme_no)
    CONSTRAINT plan_urun_aylik_adet_malzeme REFERENCES malzeme_katalog_karti (no),
  ay date NOT NULL CONSTRAINT plan_urun_aylik_adet_ayin_ilk_gunu CHECK (extract(day FROM ay) = 1),
  adet numeric NOT NULL CONSTRAINT plan_urun_aylik_adet_araligi CHECK (adet >= 0 AND adet <= 9999999),
  -- Yazan kişinin o teslim ayında gördüğü sipariş ve emir adedi; sonraki üretim ve sipariş buna göre işlenir.
  gelen_adet numeric NOT NULL CONSTRAINT plan_urun_aylik_adet_gelen_araligi CHECK (gelen_adet >= 0 AND gelen_adet <= 9999999),
  CONSTRAINT plan_urun_aylik_adet_dolu CHECK (adet > 0 OR gelen_adet > 0),
  CONSTRAINT plan_urun_aylik_adet_tekil PRIMARY KEY (malzeme_no, ay)
);
