-- Kişinin widget paneli (kart 5371): seçim kişiye bağlıdır, her cihazda aynıdır. NULL "hiç seçmedi" demektir ve rolün hazır
-- dizilimi çizilir; boş dizi "hepsini çıkardı" demektir. İkisi ayrı tutulmazsa her şeyi çıkaran kişiye hazır dizilim geri gelir.
CREATE TABLE profil_widget_tercihi (
  kisi_id int PRIMARY KEY CONSTRAINT profil_widget_tercihi_kisi_fk REFERENCES kisi,
  secim text[] CONSTRAINT profil_widget_tercihi_secim_sinir CHECK (cardinality(secim) <= 50),
  tuslar text[] CONSTRAINT profil_widget_tercihi_tuslar_sinir CHECK (cardinality(tuslar) <= 6),
  genis text[] NOT NULL DEFAULT '{}' CONSTRAINT profil_widget_tercihi_genis_sinir CHECK (cardinality(genis) <= 50),
  surum int NOT NULL DEFAULT 1 CONSTRAINT profil_widget_tercihi_surum_gecerli CHECK (surum > 0),
  guncellendi timestamptz NOT NULL DEFAULT now()
);
