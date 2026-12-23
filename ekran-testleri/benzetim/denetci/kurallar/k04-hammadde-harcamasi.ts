import { AILE, AYAK, KAPSAM_DISI, OPERASYON } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

// Harcama hammaddenin statüsüz hâlden çıkışıdır (yarı mamule dönme, sarf, fire); yarı mamulün sonraki sarfı ikinci harcama değildir.
// Kararı bekleyen ve reworkteki parça henüz işlenmemiş girdidir. Emre elle verilen fazla malzeme (K-1 a, fiili tüketim) hata değildir.
export default kural({
  no: 'K4', ad: 'Harcanan hammadde = işlenen adet x parça başı miktar', an: 'durulunca', dayanak: '1385, K-1 a',
  async kos(vt) {
    const satirlar = await vt.sorgu<{ emir: string; op: number; malzeme: string; adet: number; birim: string; beklenen: string; harcanan: string; elle: string }>(`
      WITH RECURSIVE ${AILE}, ${AYAK}, ${OPERASYON},
      girdi AS (
        SELECT r.ana_id, r.op_no, b.malzeme_no, max(b.miktar) AS miktar FROM uretim_emirleri_is_emri_bileseni b JOIN rota_isi r ON r.id = b.is_emri_id
          JOIN malzeme_katalog_karti m ON m.no = b.malzeme_no AND m.tur <> 'hizmet' WHERE r.anada GROUP BY 1, 2, 3
      ),
      ihtiyac AS (
        SELECT g.ana_id, g.malzeme_no, min(g.op_no) AS op, sum(s.saglam + s.hurda + s.bekleyen + s.red)::int AS adet, max(g.miktar) AS birim,
          sum((s.saglam + s.hurda + s.bekleyen + s.red) * g.miktar) AS miktar
        FROM girdi g JOIN op_sayi s ON s.ana_id = g.ana_id AND s.op_no = g.op_no GROUP BY 1, 2
      ),
      harcama AS (
        SELECT f.ana_id, y.malzeme_id, -sum(y.miktar) AS miktar,
          -COALESCE(sum(y.miktar) FILTER (WHERE y.is_emri_id IS NULL AND o.cikis_nedeni = 'uretime_sarf'), 0) AS elle
        FROM ayak y JOIN aile f ON f.emir_id = y.uretim_emri_id JOIN stok_hareketi h ON h.id = y.hareket_id
          JOIN stok_hareketi o ON o.id = COALESCE(h.geri_alinan_id, h.id)
        WHERE y.statu_id IS NULL AND (o.tur = 'cikis' OR (o.tur = 'transfer' AND (o.kaynak_statu_id IS NULL) <> (o.hedef_statu_id IS NULL)))
          AND o.cikis_nedeni IS DISTINCT FROM 'sevk' GROUP BY 1, 2
      )
      SELECT (SELECT e.emir_no FROM uretim_emri e WHERE e.id = i.ana_id) AS emir, i.op, (SELECT COALESCE(m.stok_kodu, m.no::text) FROM malzeme_katalog_karti m WHERE m.no = i.malzeme_no) AS malzeme,
        i.adet, trim_scale(i.birim)::text AS birim, trim_scale(round(i.miktar, 3))::text AS beklenen, trim_scale(COALESCE(h.miktar, 0))::text AS harcanan, trim_scale(COALESCE(h.elle, 0))::text AS elle
      FROM ihtiyac i LEFT JOIN harcama h ON h.ana_id = i.ana_id AND h.malzeme_id = i.malzeme_no WHERE i.adet > 0 OR COALESCE(h.miktar, 0) <> 0 ORDER BY 1, 2, 3`);
    const fazla = (s: (typeof satirlar)[number]): number => Math.round((Number(s.harcanan) - Number(s.beklenen)) * 1000) / 1000;
    const [disi] = await vt.sorgu<{ n: number }>(KAPSAM_DISI);
    const elleFazla = satirlar.filter((s) => fazla(s) > 0 && fazla(s) <= Number(s.elle)).length;
    return {
      denetlenen: satirlar.length, birim: 'emir ve malzeme',
      bulgular: satirlar.filter((s) => fazla(s) < 0 || fazla(s) > Number(s.elle)).map((s) => ({
        yer: `emir ${s.emir}, OP ${String(s.op)}, ${s.malzeme}`, beklenen: `${s.beklenen} (${String(s.adet)} adet x ${s.birim})`, gelen: s.harcanan,
      })),
      notlar: [
        ...(elleFazla > 0 ? [`${String(elleFazla)} satırda fazlası elle verilen malzeme`] : []),
        ...((disi?.n ?? 0) > 0 ? [`${String(disi?.n)} emir kapsam dışı`] : []),
      ],
    };
  },
});
