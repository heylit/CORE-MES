-- 4089 (dilim 1b, yalnız genişleten göç): alternatif kartında ve ortak alternatif kartında ölçü toleransı niteliği. Tolerans kartın tek
-- metnidir (h9, ISO 2768-f); liste niteliği gibi "Bunlardan biri" ya da Birebir. Var olan satırlar değişmez; tolerans satırı olmayan kart
-- toleransta serbesttir.

ALTER TABLE malzeme_alternatif_seti_niteligi
  DROP CONSTRAINT malzeme_alternatif_seti_niteligi_nitelik,
  ADD CONSTRAINT malzeme_alternatif_seti_niteligi_nitelik
    CHECK (nitelik IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'tolerans', 'd', 's', 'a', 'b', 't', 'D', 'h', 'l')),
  DROP CONSTRAINT malzeme_alternatif_seti_niteligi_bicim,
  ADD CONSTRAINT malzeme_alternatif_seti_niteligi_bicim CHECK (
    (nitelik IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'tolerans') AND alt IS NULL AND ust IS NULL AND pay_alt IS NULL AND pay_ust IS NULL
      AND ((kip IS NULL AND degerler IS NOT NULL AND cardinality(degerler) BETWEEN 1 AND 40) OR (kip = 'birebir' AND degerler IS NULL)))
    OR (nitelik NOT IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'tolerans') AND degerler IS NULL AND (
      ((kip IS NULL OR kip = 'aralik') AND (alt IS NOT NULL OR ust IS NOT NULL) AND pay_alt IS NULL AND pay_ust IS NULL)
      OR (kip = 'birebir' AND alt IS NULL AND ust IS NULL AND pay_alt IS NULL AND pay_ust IS NULL)
      OR (kip = 'pay' AND alt IS NULL AND ust IS NULL AND pay_alt IS NOT NULL AND pay_ust IS NOT NULL))));

ALTER TABLE malzeme_ortak_alternatif_karti_niteligi
  DROP CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_nitelik,
  ADD CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_nitelik
    CHECK (nitelik IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'tolerans', 'd', 's', 'a', 'b', 't', 'D', 'h', 'l')),
  DROP CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_bicim,
  ADD CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_bicim CHECK (
    (nitelik IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'tolerans') AND alt IS NULL AND ust IS NULL AND pay_alt IS NULL AND pay_ust IS NULL
      AND ((kip IS NULL AND degerler IS NOT NULL AND cardinality(degerler) BETWEEN 1 AND 40) OR (kip = 'birebir' AND degerler IS NULL)))
    OR (nitelik NOT IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'tolerans') AND degerler IS NULL AND (
      ((kip IS NULL OR kip = 'aralik') AND (alt IS NOT NULL OR ust IS NOT NULL) AND pay_alt IS NULL AND pay_ust IS NULL)
      OR (kip = 'birebir' AND alt IS NULL AND ust IS NULL AND pay_alt IS NULL AND pay_ust IS NULL)
      OR (kip = 'pay' AND alt IS NULL AND ust IS NULL AND pay_alt IS NOT NULL AND pay_ust IS NOT NULL))));
