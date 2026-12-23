import { AILE, AYAK, OPERASYON, YER } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

// Yalnız işin parçası (statülü, serbest). Artan hammadde istasyonda kalabilir, biten ürün teslim edilmeyi bekler. Reddedilen hatalı
// parça için stok hareketi yazılmaz, parça serbest hâlde durur; emrin toplamında o kadarı ihlal değildir.
export default kural({
  no: 'K5', ad: 'Biten işin istasyonunda, yolda ve ara alanda o emrin serbest parçası kalmaz', an: 'durulunca', dayanak: '4748, 4756',
  async kos(vt) {
    const satirlar = await vt.sorgu<{ yer: string; emir: string; miktar: string; red: string }>(`
      WITH RECURSIVE ${AILE}, ${AYAK}, ${OPERASYON},
      kalan AS (
        SELECT f.ana_id, y.malzeme_id, y.konum_id, y.parti_id, y.statu_id, sum(y.miktar) AS miktar
        FROM ayak y JOIN aile f ON f.emir_id = y.uretim_emri_id JOIN uretim_emri e ON e.id = f.ana_id AND e.durum = 'bitti'
          JOIN stok_konum k ON k.id = y.konum_id AND k.tur IN ('istasyon', 'yolda', 'ara_alan')
        WHERE y.statu_id IS NOT NULL AND y.kalite = 'serbest' GROUP BY 1, 2, 3, 4, 5 HAVING sum(y.miktar) <> 0
      ),
      reddedilen AS (
        SELECT r.ana_id, sum(h.adet * COALESCE(b.miktar, 1)) AS miktar FROM uretim_emirleri_hatali_kaydi h JOIN rota_isi r ON r.id = h.is_emri_id
          LEFT JOIN LATERAL (SELECT max(x.miktar) AS miktar FROM uretim_emirleri_is_emri_bileseni x JOIN rota_isi q ON q.id = x.is_emri_id WHERE q.ana_id = r.ana_id) b ON true
        WHERE h.karar = 'red' AND h.iptal_zamani IS NULL GROUP BY 1
      )
      SELECT ${YER('n')} AS yer, (SELECT e.emir_no FROM uretim_emri e WHERE e.id = n.ana_id) AS emir, trim_scale(n.miktar)::text AS miktar,
        COALESCE((SELECT r.miktar FROM reddedilen r WHERE r.ana_id = n.ana_id), 0)::text AS red
      FROM kalan n ORDER BY 2, 1`);
    const [say] = await vt.sorgu<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emri WHERE durum = 'bitti'");
    const redPayi = new Map(satirlar.map((s) => [s.emir, Number(s.red)]));
    const kalanlar = satirlar.filter((s) => {
      const pay = redPayi.get(s.emir) ?? 0;
      const miktar = Number(s.miktar);
      if (miktar < 0 || miktar > pay) return true;
      redPayi.set(s.emir, pay - miktar);
      return false;
    });
    return {
      denetlenen: say?.n ?? 0, birim: 'biten emir',
      bulgular: kalanlar.map((s) => ({ yer: `emir ${s.emir}, ${s.yer}`, beklenen: '0', gelen: s.miktar })),
    };
  },
});
