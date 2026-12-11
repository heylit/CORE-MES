-- Benzer parçadan ön rota (4405, CAPP K1; 1196 a değişti): her analizin şekil imzası geometri modülünde, analizden türeyen veri.
-- Yeni boş tablo. Analiz silinince imza da silinir; analiz yeniden hesaplanınca (aynı revizyon) analiz_zamani eskir ve imza yeniden yazılır.
CREATE TABLE geometri_sekil_imzasi (
  revizyon_id int PRIMARY KEY REFERENCES geometri_analiz (revizyon_id) ON DELETE CASCADE,
  -- İmza kuralının sürümü: kural değişince eski sürümlü satırlar yeniden hesaplanır.
  imza_surumu int NOT NULL CONSTRAINT geometri_sekil_imzasi_surum CHECK (imza_surumu >= 1),
  -- İmzanın hesaplandığı analizin hesap_zamani; analiz daha yeniyse imza eskidir.
  analiz_zamani timestamptz NOT NULL,
  donel boolean NOT NULL,
  -- Yüz özeti olmayan analiz: imza yalnız ölçülerden; eşleşme "kaba" gösterilir.
  kaba boolean NOT NULL,
  vektor numeric(14, 6)[] NOT NULL CONSTRAINT geometri_sekil_imzasi_vektor CHECK (cardinality(vektor) BETWEEN 1 AND 64),
  hesap_zamani timestamptz NOT NULL DEFAULT now()
);
