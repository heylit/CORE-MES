-- 4851 D7: reddedilen hareket, emrinde bir şey değişince (bitiş, sayım, kalite kararı) kendiliğinden bir kez daha denenir. İz, son denemede
-- emrin hâlini tutar; aynı hâlde yeniden denenmez. Göçten önce reddedilmiş hareketlerde boştur: onlar da bir kez denenir.
ALTER TABLE smartes_hareket ADD COLUMN deneme_izi text CONSTRAINT smartes_hareket_deneme_izi CHECK (length(deneme_izi) <= 200);
