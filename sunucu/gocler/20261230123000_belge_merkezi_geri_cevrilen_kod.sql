-- 5680 ek: onaydan geri çevrilen belgenin kodu, taslağı silinince ya da kodu değişince serbest kalır. Burada tutulur ki aynı kod "kâğıtta zaten
-- yürürlükte" beyanıyla onaysız girmesin. Onaylanan belge kodunu bir daha bırakmaz; satırın o andan sonra hükmü yoktur. Yalnız ekler.
CREATE TABLE belge_merkezi_yonetim_geri_cevrilen_kod (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  numara text NOT NULL CONSTRAINT belge_merkezi_yonetim_geri_cevrilen_kod_numara CHECK (btrim(numara) <> ''),
  eklendi timestamptz NOT NULL DEFAULT now()
);
-- Aynı kod sayılma ölçüsü belgenin tekil dizinindekidir.
CREATE UNIQUE INDEX belge_merkezi_yonetim_geri_cevrilen_kod_tek ON belge_merkezi_yonetim_geri_cevrilen_kod (replace(public.arama_sade(numara), ' ', ''));
