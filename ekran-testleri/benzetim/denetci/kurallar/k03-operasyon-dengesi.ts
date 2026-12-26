import { AILE, AYAK, HARCAMA, KAPSAM_DISI, OPERASYON } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

// Kalan sayımdan değil stoktan okunur: önceki operasyondan çıkmış, bu operasyonda henüz harcanmamış parça. Böylece eşitlik iki ayrı
// defteri karşılaştırır. Kararı bekleyen, red ve reworkteki parça stokta hâlini değiştirmeden durur (4755), kalanın içindedir.
// Sayımdan önce elle verilen malzemeyi sayım stoktan ikinci kez düşmez (2522 a); o parça yarı mamul stoğunda görünmez, en çok o kadar eksik ihlal değildir.
// Kendi yarı mamul kartıyla çıkan parça statü taşımaz, hangi operasyondan çıktığı stoktan okunamaz: orada yalnız sayım denetlenir.
export default kural({
  no: 'K3', ad: 'Her operasyonda giren = sağlam + hurda + karar bekleyen + red + reworkteki + kalan', an: 'durulunca', dayanak: '4735, 4756',
  async kos(vt) {
    const satirlar = await vt.sorgu<{
      emir: string; op: number; giren: number; saglam: number; hurda: number; bekleyen: number; red: number; rework: number; birim: string | null; stok: string; elle: string; kendi_karti: boolean;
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
      SELECT EXISTS (SELECT FROM rota_adimi a JOIN rota_adim_ciktisi c ON c.adim_id = a.id WHERE a.operasyon_id = s.onceki_operasyon AND c.cikti_malzeme_id IS NOT NULL) AS kendi_karti,
        (SELECT e.emir_no FROM uretim_emri e WHERE e.id = s.ana_id) AS emir, s.op_no AS op, s.giren, s.saglam, s.hurda, s.bekleyen + s.kalite_bekleyen AS bekleyen,
        s.red + s.kalite_red AS red, s.rework, b.miktar::text AS birim,
        round(COALESCE((SELECT sum(y.miktar) FROM ayak y JOIN aile f ON f.emir_id = y.uretim_emri_id JOIN recete_rota_statu t ON t.id = y.statu_id
          WHERE f.ana_id = s.ana_id AND t.operasyon_id = s.onceki_operasyon AND y.malzeme_id = b.malzeme_no), 0)
          / COALESCE(b.miktar, 1) - s.kalite_bekleyen - s.kalite_red - s.rework, 3)::float8::text AS stok,
        round(COALESCE((SELECT h.elle_once FROM harcama h WHERE h.ana_id = s.ana_id AND h.malzeme_id = b.malzeme_no), 0) / COALESCE(b.miktar, 1), 3)::float8::text AS elle
      FROM sirali s LEFT JOIN birim b ON b.ana_id = s.ana_id AND b.op_no = s.ilk_op AND b.cesit = 1
      WHERE s.giren IS NOT NULL ORDER BY 1, 2`);
    const islenen = (s: (typeof satirlar)[number]): number => s.saglam + s.hurda + s.bekleyen + s.red + s.rework;
    const yer = (s: (typeof satirlar)[number]): string => `emir ${s.emir}, OP ${String(s.op)}`;
    const dokum = (s: (typeof satirlar)[number]): string =>
      `sağlam ${String(s.saglam)} + hurda ${String(s.hurda)} + karar bekleyen ${String(s.bekleyen)} + red ${String(s.red)} + reworkte ${String(s.rework)}`;
    const hareketli = satirlar.filter((s) => s.giren > 0 || islenen(s) > 0);
    const [disi] = await vt.sorgu<{ n: number }>(KAPSAM_DISI);
    const stoksuz = hareketli.filter((s) => s.birim === null).length;
    const kartli = hareketli.filter((s) => s.kendi_karti).length;
    return {
      denetlenen: hareketli.length, birim: 'operasyon',
      bulgular: hareketli.flatMap((s) => {
        const kalan = s.giren - islenen(s);
        if (kalan < 0) return [{ yer: yer(s), beklenen: `en çok giren ${String(s.giren)}`, gelen: `${String(islenen(s))} (${dokum(s)})` }];
        const eksik = Math.round((kalan - Number(s.stok)) * 1000) / 1000;
        if (s.birim === null || s.kendi_karti || (eksik >= 0 && eksik <= Number(s.elle))) return [];
        return [{ yer: yer(s), beklenen: `kalan ${String(kalan)} (giren ${String(s.giren)}, işlenen ${dokum(s)})`, gelen: `stokta ${s.stok}` }];
      }),
      notlar: [
        ...(stoksuz > 0 ? [`${String(stoksuz)} operasyonda hammadde tek değil, stok kalanı karşılaştırılmadı`] : []),
        ...(kartli > 0 ? [`${String(kartli)} operasyona parça kendi yarı mamul kartıyla geliyor, stok kalanı karşılaştırılmadı`] : []),
        ...((disi?.n ?? 0) > 0 ? [`${String(disi?.n)} emir kapsam dışı`] : []),
      ],
    };
  },
});
