import { YER } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

const LOTUNA_KAVUSTU = `h.parti_id IS NULL
    AND (SELECT count(*) FROM stok_hareketi g WHERE g.zaman = h.zaman AND g.id > h.id AND g.tur = 'transfer' AND g.parti_id IS NOT NULL AND g.malzeme_id = h.malzeme_id AND g.miktar = h.miktar
      AND g.uretim_emri_id IS NOT DISTINCT FROM h.uretim_emri_id AND g.kaynak_konum_id = h.hedef_konum_id AND g.hedef_konum_id = h.kaynak_konum_id
      AND g.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id AND g.hedef_statu_id IS NOT DISTINCT FROM h.kaynak_statu_id
      AND g.kaynak_kalite_durumu IS NOT DISTINCT FROM h.hedef_kalite_durumu AND g.hedef_kalite_durumu = h.kaynak_kalite_durumu)
    >= (SELECT count(*) FROM stok_hareketi o WHERE o.zaman = h.zaman AND o.id <= h.id AND o.tur = 'transfer' AND o.parti_id IS NULL AND o.malzeme_id = h.malzeme_id AND o.miktar = h.miktar
      AND o.uretim_emri_id IS NOT DISTINCT FROM h.uretim_emri_id AND o.kaynak_konum_id = h.kaynak_konum_id AND o.hedef_konum_id = h.hedef_konum_id
      AND o.kaynak_statu_id IS NOT DISTINCT FROM h.kaynak_statu_id AND o.hedef_statu_id IS NOT DISTINCT FROM h.hedef_statu_id
      AND o.kaynak_kalite_durumu = h.kaynak_kalite_durumu AND o.hedef_kalite_durumu IS NOT DISTINCT FROM h.hedef_kalite_durumu)`;

// Karar parçanın durduğu yerde yazılır; yer değiştiren hareket kaliteyi serbest yapamaz. İki istisna vardır. Fason dönüşünün
// giriş kontrolü: karar rafla birlikte verilir, karantinadan çıkan tek hareket yazılır. Geri almaya K16 bakar.
// Lotuna kavuşan parça hâlini değiştirmez: lotsuz gider, aynı işlemde aynı miktar lotuyla aynı yere eski hâliyle döner. Her giden için ayrı bir dönen aranır.
export default kural({
  no: 'K15', ad: 'Karar bekleyen, şartlı ve red parça taşınırken kalite hâlini korur', an: 'her-adim', dayanak: '147 b, 1246',
  async kos(vt) {
    const satirlar = await vt.sorgu<{ yer: string; id: string; hedef: string; once: string; sonra: string; miktar: string }>(`
      SELECT ${YER('t')} AS yer, t.hareket_id::text AS id, (SELECT k.kod FROM stok_konum k WHERE k.id = t.hedef_konum_id) AS hedef, t.once, t.sonra, trim_scale(t.miktar)::text AS miktar
      FROM (SELECT h.id AS hareket_id, h.malzeme_id, h.kaynak_konum_id AS konum_id, h.hedef_konum_id, h.parti_id, h.kaynak_statu_id AS statu_id, h.miktar,
          COALESCE(h.kaynak_kalite_durumu, 'serbest') AS once, COALESCE(h.hedef_kalite_durumu, 'serbest') AS sonra
        FROM stok_hareketi h WHERE h.tur = 'transfer' AND h.kaynak_konum_id <> h.hedef_konum_id
          AND NOT (h.kaynak_kalite_durumu = 'karar_bekliyor' AND h.aciklama LIKE 'Fason GKK kararı%'
            AND EXISTS (SELECT FROM stok_konum q WHERE q.id = h.kaynak_konum_id AND q.tur = 'karantina') AND EXISTS (SELECT FROM uretim_emirleri_is_emri i WHERE i.id = h.is_emri_id AND (i.fason_firma_id IS NOT NULL OR i.fason_firmasiz)))
          AND NOT (${LOTUNA_KAVUSTU})) t
      WHERE t.once <> 'serbest' AND t.sonra <> t.once ORDER BY t.hareket_id`);
    const [say] = await vt.sorgu<{ n: number }>(
      "SELECT count(*)::int AS n FROM stok_hareketi WHERE tur = 'transfer' AND kaynak_konum_id <> hedef_konum_id AND COALESCE(kaynak_kalite_durumu, 'serbest') <> 'serbest'");
    return {
      denetlenen: say?.n ?? 0, birim: 'serbest olmayan taşıma',
      bulgular: satirlar.map((s) => ({ yer: `${s.yer} -> ${s.hedef}, ${s.miktar}`, beklenen: s.once, gelen: s.sonra })),
    };
  },
});
