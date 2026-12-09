-- 4298: firmadan firmaya doğrudan giden parça kayıtta da TMI'ye girer ve sonraki firmaya çıkar; iki satır bu bayrakla ayırt edilir.
-- Var olan hareketler false; defter yalnız eklenir, hiçbir satır yeniden yazılmaz.
ALTER TABLE stok_hareketi ADD COLUMN dogrudan_sevk boolean NOT NULL DEFAULT false;
