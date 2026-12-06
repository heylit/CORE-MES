-- 4232-4: paketin türetilmiş çizim verisi (derived) gövdeden ayrı, anahtar başına bir satır tutulur: paket yazımı yüzlerce KB'ı yeniden
-- yazmasın, sunucunun paket okumaları çizimleri taşımasın. Gövdede yerine işaret kalır (sunucu/moduller/arkon/kurallar.ts hazirVeriyiBol).
CREATE TABLE arkon_hazir_veri (
  depo text NOT NULL DEFAULT 'pkgs' CONSTRAINT arkon_hazir_veri_depo_degeri CHECK (depo = 'pkgs'),
  kimlik text NOT NULL,
  anahtar text NOT NULL,
  govde jsonb NOT NULL,
  PRIMARY KEY (depo, kimlik, anahtar),
  CONSTRAINT arkon_hazir_veri_paketi FOREIGN KEY (depo, kimlik) REFERENCES arkon_belge (depo, kimlik) ON DELETE CASCADE
);
