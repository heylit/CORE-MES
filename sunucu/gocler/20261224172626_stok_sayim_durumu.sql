-- 4997: sayım işlem görmüş (statülü) ve kalitesi serbest olmayan stoğu da sayar; bekleyen fark sayılan satırın statüsünü ve kalitesini taşır.
-- Var olan satırlar statüsüz serbesttir (o güne dek yalnız o sayılıyordu); veri silinmez ya da dönüştürülmez.
ALTER TABLE stok_sayim_farki
  ADD COLUMN statu_id integer CONSTRAINT stok_sayim_farki_statu_var REFERENCES recete_rota_statu (id),
  ADD COLUMN kalite_durumu text NOT NULL DEFAULT 'serbest' CONSTRAINT stok_sayim_farki_kalite_degeri CHECK (kalite_durumu IN ('serbest', 'karar_bekliyor', 'sartli', 'red')),
  -- Sayım yazılırken (bakiye kilidi altında) defterin son hareketi: sayımdan sonraki kalite kararı saatle değil kimlikle bulunur. Bu göçten
  -- önceki farkta ve sıfırlamada boştur.
  ADD COLUMN son_hareket_id bigint,
  -- Aynı lotun toplamı tutuyor, parça başka durumda: fark onaylanmaz, yalnız reddedilir.
  ADD COLUMN yalniz_ret boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT stok_sayim_farki_sifirlama_serbest CHECK (kaynak <> 'sifirlama' OR (statu_id IS NULL AND kalite_durumu = 'serbest')),
  ADD CONSTRAINT stok_sayim_farki_yalniz_ret CHECK (NOT (yalniz_ret AND durum = 'onaylandi'));
DROP INDEX stok_sayim_farki_bekleyen_tek;
CREATE UNIQUE INDEX stok_sayim_farki_bekleyen_tek ON stok_sayim_farki (konum_id, malzeme_id, (COALESCE(parti_id, 0)), (COALESCE(statu_id, 0)), kalite_durumu) WHERE durum = 'bekliyor';
CREATE INDEX stok_sayim_farki_statu_idx ON stok_sayim_farki (statu_id) WHERE statu_id IS NOT NULL;
