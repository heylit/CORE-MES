-- Ekran açılış süresi (kart 4625): istemcinin ölçtüğü rota geçiş süresi; hedefteki "ekran açılma 1 sn altı" ölçüsünün ham verisi (90 gün).
-- Yeni, boş tablo; başka tabloya bağlanmaz, kişi tutulmaz. Satırı yalnız saglik modülü yazar ve süresi geçeni siler.
-- Rota kimliksiz şablondur ("/uretim-emirleri/:id"); sorgu dizgesi ve gövde hiçbir alana girmez.
CREATE TABLE saglik_ekran_acilis (
  id bigint GENERATED ALWAYS AS IDENTITY CONSTRAINT saglik_ekran_acilis_pk PRIMARY KEY,
  rota text NOT NULL CONSTRAINT saglik_ekran_acilis_rota CHECK (length(rota) BETWEEN 1 AND 120),
  sure_ms integer NOT NULL CONSTRAINT saglik_ekran_acilis_sure CHECK (sure_ms BETWEEN 0 AND 30000),
  -- Yavaş ekranı kullanıcı bekleyemeyip terk ederse ölçü atılmaz: ortanca yalnız "tamam"dan, terk ve zaman aşımı oranı yanında (4625 Risk).
  sonuc text NOT NULL CONSTRAINT saglik_ekran_acilis_sonuc CHECK (sonuc IN ('tamam', 'hata', 'terk', 'zaman-asimi')),
  -- Veri istemeden önbellekten çizilen açılış: ortancayı aşağı çeker, ayrıca gösterilir.
  onbellek boolean NOT NULL DEFAULT false,
  an timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX saglik_ekran_acilis_an ON saglik_ekran_acilis (an DESC);
CREATE INDEX saglik_ekran_acilis_rota_an ON saglik_ekran_acilis (rota, an DESC);
