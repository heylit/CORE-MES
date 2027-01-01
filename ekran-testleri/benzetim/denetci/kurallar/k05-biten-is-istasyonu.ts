import { AILE, AYAK, ONAYLI_EKSI, OPERASYON, YER } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

// Yalnız işin parçası (statülü, serbest). Artan hammadde istasyonda kalabilir, biten ürün teslim edilmeyi bekler. Emrin gerekenden fazla
// parçası açıklanabiliyorsa o kadarı ihlal değildir: reddedilen hatalı parça (hareketi yazılmaz, serbest durur), iptal edilen kolun parçası,
// üst iş bittikten sonra süren kolun bekleyen parçası ve kapanmış başka emrin artığından alınan. Artığı aynı satırda başka emir kullandıysa
// parça orada durmuyordur; kullanımın yerinde olup olmadığına K6 bakar. Bir operasyonda işin adedinden fazla sayılan parça sonraki operasyonda
// sayılmadıysa orada durur; açıklanan yalnız o operasyonun parçasıdır. Emrin onayla fazla gönderdiği fason, gidiş azaltılana dek eksi bırakır
// (K1 ile aynı iz). Süren kolun parçası başka yerdeyse üst işin eksisi kol kadar açıklanır; ailenin aynı yerde artısı varsa
// ya da kol kapandıysa eksi ihlaldir. Açıklanan parça sessiz geçilmez, yeriyle nota yazılır: emrin kendi parçası başka yerde unutulmuş olabilir.
type Satir = { yer: string; emir: string; durum: string; miktar: string; pay: string; statu: number; artan: string; onayli: string; suren: string };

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
        UNION ALL SELECT f.ana_id, e.adet FROM uretim_emri e JOIN aile f ON f.emir_id = e.id WHERE e.durum NOT IN ('bitti', 'iptal') AND e.ust_emir_id IS NOT NULL
      ),
      artan AS (
        SELECT s.ana_id, s.operasyon_id, s.saglam - GREATEST(t.adet, COALESCE(lead(s.saglam + s.hurda + s.bekleyen + s.red + s.kalite_bekleyen + s.kalite_red + s.rework)
          OVER (PARTITION BY s.ana_id ORDER BY s.op_no), 0)) AS adet
        FROM op_sayi s JOIN (SELECT f.ana_id, sum(e.adet) AS adet FROM uretim_emri e JOIN aile f ON f.emir_id = e.id WHERE e.birlestigi_emir_id IS NULL GROUP BY 1) t ON t.ana_id = s.ana_id
        WHERE NOT s.kontrol_disi
      )
      SELECT ${YER('n')} AS yer, (SELECT e.emir_no FROM uretim_emri e WHERE e.id = n.ana_id) AS emir, n.durum, trim_scale(n.miktar)::text AS miktar,
        COALESCE((SELECT sum(z.adet * COALESCE(b.miktar, 1)) FROM fazla z LEFT JOIN birim b ON b.ana_id = z.ana_id WHERE z.ana_id = n.ana_id), 0)::text AS pay, n.statu_id AS statu,
        COALESCE((SELECT max(z.adet) * COALESCE(max(b.miktar), 1) FROM artan z JOIN recete_rota_statu t ON t.operasyon_id = z.operasyon_id LEFT JOIN birim b ON b.ana_id = z.ana_id
          WHERE z.ana_id = n.ana_id AND t.id = n.statu_id AND z.adet > 0), 0)::text AS artan,
        ${ONAYLI_EKSI('n', "'serbest'", 'EXISTS (SELECT FROM aile z WHERE z.emir_id = h.uretim_emri_id AND z.ana_id = n.ana_id)')}::text AS onayli,
        CASE WHEN EXISTS (SELECT FROM kalan p WHERE p.ana_id = n.ana_id AND p.malzeme_id = n.malzeme_id AND p.konum_id = n.konum_id AND p.statu_id = n.statu_id AND p.miktar > 0) THEN 0
          ELSE COALESCE((SELECT sum(e.adet) * COALESCE(max(b.miktar), 1) FROM uretim_emri e JOIN aile f ON f.emir_id = e.id LEFT JOIN birim b ON b.ana_id = f.ana_id
          WHERE f.ana_id = n.ana_id AND e.ust_emir_id IS NOT NULL AND e.durum NOT IN ('bitti', 'iptal')), 0) END::text AS suren
      FROM kalan n ORDER BY 2, 1`);
    const [say] = await vt.sorgu<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emri WHERE durum = 'bitti'");
    const { kalan, alinan } = artiklariDus(satirlar);
    const paylar = new Map(satirlar.map((s) => [s.emir, Number(s.pay) + (alinan.get(s.emir) ?? 0)]));
    const artanlar = new Map(satirlar.map((s) => [`${s.emir}|${String(s.statu)}`, Number(s.artan)]));
    const harcanan = new Map<string, number>();
    const notlar: string[] = [];
    // Bir kısmı açıklanan satırın yalnız kalanı ihlaldir; açıklanan kadarı başka satırda yeniden kullanılmaz.
    const kalanlar = kalan.flatMap((s): Satir[] => {
      const pay = paylar.get(s.emir) ?? 0;
      const miktar = Number(s.miktar);
      if (miktar < 0) {
        if (-miktar > Number(s.onayli)) {
          const kolun = Math.min(-miktar, Math.max(0, Number(s.suren) - (harcanan.get(s.emir) ?? 0)));
          if (kolun === 0) return [s];
          harcanan.set(s.emir, Math.round(((harcanan.get(s.emir) ?? 0) + kolun) * 1000) / 1000);
          notlar.push(`emir ${s.emir}, ${s.yer}: ${String(-kolun)} açıklandı (süren kolun başka yerdeki parçası)`);
          const kalanEksi = Math.round((miktar + kolun) * 1000) / 1000;
          return kalanEksi < 0 ? [{ ...s, miktar: String(kalanEksi) }] : [];
        }
        notlar.push(`emir ${s.emir}, ${s.yer}: ${s.miktar} açıklandı (onayla fazla gönderilen fason)`);
        return [];
      }
      const anahtar = `${s.emir}|${String(s.statu)}`;
      const fazladan = Math.min(miktar, artanlar.get(anahtar) ?? 0);
      const payi = Math.min(Math.round((miktar - fazladan) * 1000) / 1000, pay);
      const acik = Math.round((miktar - fazladan - payi) * 1000) / 1000;
      artanlar.set(anahtar, (artanlar.get(anahtar) ?? 0) - fazladan);
      if (fazladan > 0) notlar.push(`emir ${s.emir}, ${s.yer}: ${String(fazladan)} açıklandı (işin adedinden fazla sayılan)`);
      paylar.set(s.emir, Math.round((pay - payi) * 1000) / 1000);
      if (payi > 0) notlar.push(`emir ${s.emir}, ${s.yer}: ${String(payi)} açıklandı (ret, iptal edilen ya da süren kol, kapanmış işin artığı)`);
      return acik > 0 ? [{ ...s, miktar: String(acik) }] : [];
    });
    return {
      denetlenen: say?.n ?? 0, birim: 'biten emir',
      bulgular: kalanlar.map((s) => ({ yer: `emir ${s.emir}, ${s.yer}`, beklenen: '0', gelen: s.miktar })),
      ...(notlar.length > 0 ? { notlar } : {}),
    };
  },
});
