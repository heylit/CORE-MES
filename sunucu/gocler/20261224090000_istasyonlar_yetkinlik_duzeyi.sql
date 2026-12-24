-- Yetkinlik düzeyi (4967 IS-5): 1 hiç bilmez, 5 çok iyi bilir. Var olan kayıtta düzey bilinmez, boş kalır; hiçbir satır yeniden yazılmaz.
-- Defter de düzeyi taşır; düzeyden önceki satırlarda boştur.
ALTER TABLE istasyonlar_yetkinlik
  ADD COLUMN duzey smallint CONSTRAINT istasyonlar_yetkinlik_duzey_aralik CHECK (duzey BETWEEN 1 AND 5);
ALTER TABLE istasyonlar_yetkinlik_gecmisi ADD COLUMN duzey smallint;
