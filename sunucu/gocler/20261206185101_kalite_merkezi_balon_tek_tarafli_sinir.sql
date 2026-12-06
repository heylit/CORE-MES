-- 4207 dilim 3b: balon sınırı tek taraflı olabilir ("en az 7", "en çok Ra 1,6"). Her taraf boş ya da sonlu ondalıktır (NaN ve sonsuz
-- numeric'te geçerlidir, uygunluk kuralı basamak basamak karşılaştırır); ikisi doluysa alt <= üst. Yalnız genişler, var olan satırlar geçer.
ALTER TABLE kalite_merkezi_balon DROP CONSTRAINT kalite_merkezi_balon_sinir;
ALTER TABLE kalite_merkezi_balon ADD CONSTRAINT kalite_merkezi_balon_sinir CHECK (
  (alt IS NULL OR alt::text ~ '^-?[0-9]+(\.[0-9]+)?$')
  AND (ust IS NULL OR ust::text ~ '^-?[0-9]+(\.[0-9]+)?$')
  AND (alt IS NULL OR ust IS NULL OR alt <= ust)
);
