-- 4141 kabul süresi: rol ve rolden kişiye giden görevde kişi süre içinde başlatmazsa görev rolün havuzuna düşer.
-- Yalnız ekleme: iki boş olabilen sütun, iki kısıt ve olay listesine 'sure'; var olan satırlar NULL ile geçerli kalır, veri değişmez.
-- Geri alma: sütunları ve kısıtları düşürmek; 'sure' olayı varsa önce o satırlar silinir.
ALTER TABLE projeler_gorev_sablon_kalemi
  ADD COLUMN kabul_gun int CONSTRAINT projeler_gorev_sablon_kalemi_kabul_gun CHECK (kabul_gun BETWEEN 1 AND 30),
  ADD CONSTRAINT projeler_gorev_sablon_kalemi_kabul_kisili CHECK (kabul_gun IS NULL OR (yapan_kisi_id IS NOT NULL AND yapan_rol_id IS NOT NULL));
-- Kabul için son gün yalnız kişide duran ve düşeceği rolü bilinen görevde olur; kişi başlatınca ya da görev kişiden düşünce boşalır.
ALTER TABLE projeler_gorev
  ADD COLUMN kabul_son date,
  ADD CONSTRAINT projeler_gorev_kabul_son_rollu CHECK (kabul_son IS NULL OR (sorumlu_kisi_id IS NOT NULL AND ustlenilen_rol_id IS NOT NULL));
CREATE INDEX projeler_gorev_kabul_son_idx ON projeler_gorev (kabul_son) WHERE kabul_son IS NOT NULL;
ALTER TABLE projeler_gorev_olayi
  DROP CONSTRAINT projeler_gorev_olayi_olay,
  ADD CONSTRAINT projeler_gorev_olayi_olay CHECK (olay IN ('ustlen', 'basla', 'bitti', 'onay', 'geri', 'cevir', 'iptal', 'sure'));
