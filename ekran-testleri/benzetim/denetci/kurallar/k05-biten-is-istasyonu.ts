import { AILE, AYAK, OPERASYON, YER } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

// Yalnız işin parçası (statülü, serbest). Artan hammadde istasyonda kalabilir, biten ürün teslim edilmeyi bekler. Emrin gerekenden fazla
// parçası açıklanabiliyorsa o kadarı ihlal değildir: reddedilen hatalı parça (hareketi yazılmaz, serbest durur), iptal edilen kolun parçası ve
// kapanmış başka emrin artığından alınan. Artığı aynı satırda başka emir kullandıysa parça orada durmuyordur; kullanımın yerinde olup
// olmadığına K6 bakar. Açıklanan parça sessiz geçilmez, yeriyle nota yazılır: emrin kendi parçası başka yerde unutulmuş olabilir.
type Satir = { yer: string; emir: string; durum: string; miktar: string; pay: string };

// Aynı satırda kapanmış emrin artığı, başka emrin oradan fazla aldığıyla karşılıklı düşer. Biten emirlerin sıfırlanmayan satırları döner;
// alinan, emrin başkasının artığından aldığıdır.
function artiklariDus(satirlar: readonly Satir[]): { kalan: Satir[]; alinan: Map<string, number> } {
  const kalan = satirlar.map((s) => ({ s, bin: Math.round(Number(s.miktar) * 1000) }));
  const alinan = new Map<string, number>();
  for (const artan of kalan) {
    if ((artan.s.durum !== 'bitti' && artan.s.durum !== 'iptal') || artan.bin <= 0) continue;
    for (const alan of kalan) {
      if (alan.s.yer !== artan.s.yer || alan.bin >= 0) continue;
      const m = Math.min(artan.bin, -alan.bin);
      artan.bin -= m;
      alan.bin += m;
      alinan.set(alan.s.emir, (alinan.get(alan.s.emir) ?? 0) + m / 1000);
    }
  }
  return { kalan: kalan.filter((x) => x.s.durum === 'bitti' && x.bin !== 0).map((x) => ({ ...x.s, miktar: String(x.bin / 1000) })), alinan };
}

export default kural({
  no: 'K5', ad: 'Biten işin istasyonunda, yolda ve ara alanda o emrin serbest parçası kalmaz', an: 'durulunca', dayanak: '4748, 4756',
  async kos(vt) {
    const satirlar = await vt.sorgu<Satir>(`
      WITH RECURSIVE ${AILE}, ${AYAK}, ${OPERASYON},
      kalan AS (
        SELECT f.ana_id, e.durum, y.malzeme_id, y.konum_id, y.parti_id, y.statu_id, sum(y.miktar) AS miktar
        FROM ayak y JOIN aile f ON f.emir_id = y.uretim_emri_id JOIN uretim_emri e ON e.id = f.ana_id
          JOIN stok_konum k ON k.id = y.konum_id AND k.tur IN ('istasyon', 'yolda', 'ara_alan')
        WHERE y.statu_id IS NOT NULL AND y.kalite = 'serbest' GROUP BY 1, 2, 3, 4, 5, 6 HAVING sum(y.miktar) <> 0
      ),
      birim AS (
        SELECT q.ana_id, max(x.miktar) AS miktar FROM uretim_emirleri_is_emri_bileseni x JOIN rota_isi q ON q.id = x.is_emri_id GROUP BY 1
      ),
      fazla AS (
        SELECT r.ana_id, h.adet FROM uretim_emirleri_hatali_kaydi h JOIN rota_isi r ON r.id = h.is_emri_id WHERE h.karar = 'red' AND h.iptal_zamani IS NULL
          AND NOT EXISTS (SELECT FROM uretim_emri e WHERE e.id = h.uretim_emri_id AND e.durum = 'iptal' AND e.ust_emir_id IS NOT NULL AND e.birlestigi_emir_id IS NULL)
        UNION ALL SELECT f.ana_id, e.adet FROM uretim_emri e JOIN aile f ON f.emir_id = e.id WHERE e.durum = 'iptal' AND e.ust_emir_id IS NOT NULL AND e.birlestigi_emir_id IS NULL
      )
      SELECT ${YER('n')} AS yer, (SELECT e.emir_no FROM uretim_emri e WHERE e.id = n.ana_id) AS emir, n.durum, trim_scale(n.miktar)::text AS miktar,
        COALESCE((SELECT sum(z.adet * COALESCE(b.miktar, 1)) FROM fazla z LEFT JOIN birim b ON b.ana_id = z.ana_id WHERE z.ana_id = n.ana_id), 0)::text AS pay
      FROM kalan n ORDER BY 2, 1`);
    const [say] = await vt.sorgu<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emri WHERE durum = 'bitti'");
    const { kalan, alinan } = artiklariDus(satirlar);
    const paylar = new Map(satirlar.map((s) => [s.emir, Number(s.pay) + (alinan.get(s.emir) ?? 0)]));
    const notlar: string[] = [];
    const kalanlar = kalan.filter((s) => {
      const pay = paylar.get(s.emir) ?? 0;
      const miktar = Number(s.miktar);
      if (miktar < 0 || miktar > pay) return true;
      paylar.set(s.emir, pay - miktar);
      notlar.push(`emir ${s.emir}, ${s.yer}: ${s.miktar} açıklandı (ret, iptal edilen kol ya da kapanmış işin artığı)`);
      return false;
    });
    return {
      denetlenen: say?.n ?? 0, birim: 'biten emir',
      bulgular: kalanlar.map((s) => ({ yer: `emir ${s.emir}, ${s.yer}`, beklenen: '0', gelen: s.miktar })),
      ...(notlar.length > 0 ? { notlar } : {}),
    };
  },
});
