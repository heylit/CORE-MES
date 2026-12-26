import { AILE, AYAK, HARCAMA, KAPSAM_DISI, OPERASYON } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

// Kalan sayımdan değil stoktan okunur: önceki operasyondan çıkmış, bu operasyonda henüz harcanmamış parça. Böylece eşitlik iki ayrı
// defteri karşılaştırır. Kararı bekleyen, red ve reworkteki parça stokta hâlini değiştirmeden durur (4755), kalanın içindedir.
// Sayımdan önce elle verilen malzemeyi sayım stoktan ikinci kez düşmez (2522 a); o parça yarı mamul stoğunda görünmez, en çok o kadar eksik ihlal değildir.
// Kendi yarı mamul kartını çıkaran operasyondan sonra parça hammadde değil o karttır: karttan yeni çıkanın statüsü yoktur, sonraki sayım aynı
// kartı kendi statüsüne çevirir. Aynı kartı iki operasyon çıkarıyorsa statüsüz parçanın hangisinden geldiği okunamaz: orada yalnız sayım
// denetlenir. Karttan elle verilen parça da kart stoğundan düşer, sayımdan sonra verilse de.
export default kural({
  no: 'K3', ad: 'Her operasyonda giren = sağlam + hurda + karar bekleyen + red + reworkteki + kalan', an: 'durulunca', dayanak: '4735, 4756',
  async kos(vt) {
    const satirlar = await vt.sorgu<{
      emir: string; op: number; giren: number; saglam: number; hurda: number; bekleyen: number; red: number; rework: number; birim: string | null; stok: string; elle: string; belirsiz_kart: boolean;
    }>(`
      WITH RECURSIVE ${AILE}, ${AYAK}, ${OPERASYON}, ${HARCAMA},
      sirali AS (
        SELECT s.*, lag(s.saglam) OVER w AS giren, lag(s.operasyon_id) OVER w AS onceki_operasyon, first_value(s.op_no) OVER w AS ilk_op
        FROM op_sayi s WHERE NOT s.kontrol_disi WINDOW w AS (PARTITION BY s.ana_id ORDER BY s.op_no)
      ),
      birim AS (
        SELECT r.ana_id, r.op_no, b.malzeme_no, max(b.miktar) AS miktar, count(*) OVER (PARTITION BY r.ana_id, r.op_no) AS cesit
        FROM uretim_emirleri_is_emri_bileseni b JOIN rota_isi r ON r.id = b.is_emri_id WHERE r.anada GROUP BY 1, 2, 3
      )
      SELECT COALESCE(k.yeni AND k.adim > 1, false) AS belirsiz_kart, (SELECT e.emir_no FROM uretim_emri e WHERE e.id = s.ana_id) AS emir, s.op_no AS op, s.giren, s.saglam, s.hurda,
        s.bekleyen + s.kalite_bekleyen AS bekleyen, s.red + s.kalite_red AS red, s.rework, m.birim::text AS birim,
        round(COALESCE((SELECT sum(y.miktar) FROM ayak y JOIN aile f ON f.emir_id = y.uretim_emri_id LEFT JOIN recete_rota_statu t ON t.id = y.statu_id
          WHERE f.ana_id = s.ana_id AND y.malzeme_id = m.no AND CASE WHEN k.yeni THEN y.statu_id IS NULL ELSE t.operasyon_id = s.onceki_operasyon END), 0)
          / COALESCE(m.birim, 1) - s.kalite_bekleyen - s.kalite_red - s.rework, 3)::float8::text AS stok,
        round(COALESCE((SELECT h.elle_once + CASE WHEN k.kart IS NULL THEN 0 ELSE h.elle_sonra END FROM harcama h WHERE h.ana_id = s.ana_id AND h.malzeme_id = m.no), 0) / COALESCE(m.birim, 1), 3)::float8::text AS elle
      FROM sirali s LEFT JOIN birim b ON b.ana_id = s.ana_id AND b.op_no = s.ilk_op AND b.cesit = 1
        LEFT JOIN LATERAL (
          SELECT c.cikti_malzeme_id AS kart, r.operasyon_id = s.onceki_operasyon AS yeni,
            (SELECT count(*) FROM rota_adimi a2 JOIN rota_adim_ciktisi c2 ON c2.adim_id = a2.id WHERE a2.revizyon_id = a.revizyon_id AND c2.cikti_malzeme_id = c.cikti_malzeme_id) AS adim
          FROM rota_isi r JOIN uretim_emri e ON e.id = r.ana_id JOIN rota_adimi a ON a.revizyon_id = e.kaynak_rota_revizyonu_id AND a.operasyon_id = r.operasyon_id JOIN rota_adim_ciktisi c ON c.adim_id = a.id
          WHERE r.ana_id = s.ana_id AND r.anada AND r.op_no < s.op_no AND c.cikti_malzeme_id IS NOT NULL ORDER BY r.op_no DESC LIMIT 1) k ON true
        CROSS JOIN LATERAL (SELECT COALESCE(k.kart, b.malzeme_no) AS no, CASE WHEN k.kart IS NULL THEN b.miktar ELSE 1 END AS birim) m
      WHERE s.giren IS NOT NULL ORDER BY 1, 2`);
    const islenen = (s: (typeof satirlar)[number]): number => s.saglam + s.hurda + s.bekleyen + s.red + s.rework;
    const yer = (s: (typeof satirlar)[number]): string => `emir ${s.emir}, OP ${String(s.op)}`;
    const dokum = (s: (typeof satirlar)[number]): string =>
      `sağlam ${String(s.saglam)} + hurda ${String(s.hurda)} + karar bekleyen ${String(s.bekleyen)} + red ${String(s.red)} + reworkte ${String(s.rework)}`;
    const hareketli = satirlar.filter((s) => s.giren > 0 || islenen(s) > 0);
    const [disi] = await vt.sorgu<{ n: number }>(KAPSAM_DISI);
    const stoksuz = hareketli.filter((s) => s.birim === null).length;
    const kartli = hareketli.filter((s) => s.belirsiz_kart).length;
    return {
      denetlenen: hareketli.length, birim: 'operasyon',
      bulgular: hareketli.flatMap((s) => {
        const kalan = s.giren - islenen(s);
        if (kalan < 0) return [{ yer: yer(s), beklenen: `en çok giren ${String(s.giren)}`, gelen: `${String(islenen(s))} (${dokum(s)})` }];
        const eksik = Math.round((kalan - Number(s.stok)) * 1000) / 1000;
        if (s.birim === null || s.belirsiz_kart || (eksik >= 0 && eksik <= Number(s.elle))) return [];
        return [{ yer: yer(s), beklenen: `kalan ${String(kalan)} (giren ${String(s.giren)}, işlenen ${dokum(s)})`, gelen: `stokta ${s.stok}` }];
      }),
      notlar: [
        ...(stoksuz > 0 ? [`${String(stoksuz)} operasyonda hammadde tek değil, stok kalanı karşılaştırılmadı`] : []),
        ...(kartli > 0 ? [`${String(kartli)} operasyona gelen kartı iki operasyon çıkarıyor, stok kalanı karşılaştırılmadı`] : []),
        ...((disi?.n ?? 0) > 0 ? [`${String(disi?.n)} emir kapsam dışı`] : []),
      ],
    };
  },
});
