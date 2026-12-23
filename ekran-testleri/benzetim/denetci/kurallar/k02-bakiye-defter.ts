import { kural } from '../kural.ts';

export default kural({
  no: 'K2', ad: 'Stok bakiyesi, hareketlerin toplamına satır satır eşit', an: 'her-adim', dayanak: '4748',
  async kos(vt) {
    const satirlar = await vt.sorgu<{ yer: string; defter: string; bakiye: string }>(`
      WITH hareket AS (
        SELECT malzeme_id, kaynak_konum_id AS konum_id, parti_id, kaynak_statu_id AS statu_id, COALESCE(kaynak_kalite_durumu, 'serbest') AS kalite, -miktar AS miktar
        FROM stok_hareketi WHERE kaynak_konum_id IS NOT NULL
        UNION ALL
        SELECT malzeme_id, hedef_konum_id, COALESCE(hedef_parti_id, parti_id), hedef_statu_id, COALESCE(hedef_kalite_durumu, 'serbest'), miktar
        FROM stok_hareketi WHERE hedef_konum_id IS NOT NULL
        UNION ALL
        SELECT malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, 0 FROM stok_bakiye
      ), defter AS (SELECT malzeme_id, konum_id, parti_id, statu_id, kalite, sum(miktar) AS miktar FROM hareket GROUP BY 1, 2, 3, 4, 5),
      kiyas AS (
        SELECT d.*, COALESCE((SELECT sum(b.miktar) FROM stok_bakiye b WHERE b.malzeme_id = d.malzeme_id AND b.konum_id = d.konum_id
            AND b.parti_id IS NOT DISTINCT FROM d.parti_id AND b.statu_id IS NOT DISTINCT FROM d.statu_id AND b.kalite_durumu = d.kalite), 0) AS bakiye
        FROM defter d)
      SELECT concat_ws(', ', COALESCE(m.stok_kodu, m.no::text), k.kod, 'lot ' || p.lot_no, 'statü ' || c.statu_id, c.kalite) AS yer, c.miktar::text AS defter, c.bakiye::text AS bakiye
      FROM kiyas c JOIN malzeme_katalog_karti m ON m.no = c.malzeme_id JOIN stok_konum k ON k.id = c.konum_id LEFT JOIN stok_parti p ON p.id = c.parti_id
      WHERE c.miktar <> c.bakiye ORDER BY 1`);
    const [say] = await vt.sorgu<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi');
    return {
      denetlenen: say?.n ?? 0, birim: 'hareket',
      bulgular: satirlar.map((s) => ({ yer: s.yer, beklenen: `hareketlerin toplamı ${s.defter}`, gelen: `bakiye ${s.bakiye}` })),
    };
  },
});
