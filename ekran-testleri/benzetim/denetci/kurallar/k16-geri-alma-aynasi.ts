import { kural } from '../kural.ts';

// Geri alma hareketin tersidir: aynı malzeme, miktar, lot, statü ve kalite, yer değiştirmiş uçlarla; bir hareket bir kez geri alınır.
// Kopan parça bakiyede görünmeyebilir (malzeme toplamı tutar); hareketin kendisine bakılır.
export default kural({
  no: 'K16', ad: 'Geri alma, geri aldığı hareketin tam tersidir', an: 'her-adim', dayanak: '186 a, 1388 a',
  async kos(vt) {
    const satirlar = await vt.sorgu<{ yer: string; fark: string }>(`
      SELECT 'hareket ' || g.id || ' (geri alınan ' || o.id || ')' AS yer, concat_ws(', ',
        CASE WHEN g.malzeme_id <> o.malzeme_id THEN 'malzeme farklı' END,
        CASE WHEN g.miktar <> o.miktar THEN 'miktar ' || trim_scale(o.miktar)::text || ' yerine ' || trim_scale(g.miktar)::text END,
        CASE WHEN (g.kaynak_konum_id, g.hedef_konum_id) IS DISTINCT FROM (o.hedef_konum_id, o.kaynak_konum_id) THEN 'konum ters değil' END,
        CASE WHEN (g.kaynak_statu_id, g.hedef_statu_id) IS DISTINCT FROM (o.hedef_statu_id, o.kaynak_statu_id) THEN 'statü ters değil' END,
        CASE WHEN (CASE WHEN g.kaynak_konum_id IS NOT NULL THEN COALESCE(g.kaynak_kalite_durumu, 'serbest') END, CASE WHEN g.hedef_konum_id IS NOT NULL THEN COALESCE(g.hedef_kalite_durumu, 'serbest') END)
          IS DISTINCT FROM (CASE WHEN o.hedef_konum_id IS NOT NULL THEN COALESCE(o.hedef_kalite_durumu, 'serbest') END, CASE WHEN o.kaynak_konum_id IS NOT NULL THEN COALESCE(o.kaynak_kalite_durumu, 'serbest') END) THEN 'kalite ters değil' END,
        CASE WHEN g.kaynak_konum_id IS NOT NULL AND g.parti_id IS DISTINCT FROM COALESCE(o.hedef_parti_id, o.parti_id)
          OR g.hedef_konum_id IS NOT NULL AND COALESCE(g.hedef_parti_id, g.parti_id) IS DISTINCT FROM o.parti_id THEN 'lot ters değil' END,
        CASE WHEN o.tur = 'geri_alma' THEN 'geri almanın geri alması' END,
        CASE WHEN EXISTS (SELECT FROM stok_hareketi b WHERE b.geri_alinan_id = o.id AND b.id < g.id) THEN 'ikinci kez geri alınmış' END) AS fark
      FROM stok_hareketi g JOIN stok_hareketi o ON o.id = g.geri_alinan_id WHERE g.tur = 'geri_alma' ORDER BY g.id`);
    return {
      denetlenen: satirlar.length, birim: 'geri alma',
      bulgular: satirlar.filter((s) => s.fark !== '').map((s) => ({ yer: s.yer, beklenen: 'hareketin tersi', gelen: s.fark })),
    };
  },
});
