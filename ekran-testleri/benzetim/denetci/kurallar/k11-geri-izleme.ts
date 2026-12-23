import { AILE, AYAK, KAPSAM_DISI, OPERASYON } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

// Müşteri bir parçayı geri getirdiğinde sorulan zincir: ürünün lotu, onu işleyen her operasyonun kaydı, harcanan hammaddenin lotu.
// Kişi sayımda zorunlu sütundur, ayrıca aranmaz. Lot, malzemenin lotu tutuluyorsa istenir.
export default kural({
  no: 'K11', ad: 'Sevk edilen parçadan lota, operasyona ve hammaddeye geri gidilir', an: 'durulunca', dayanak: 'fark 5 (izlenebilirlik), 1385',
  async kos(vt) {
    const satirlar = await vt.sorgu<{ emir: string; lotsuz: string; oplar: string | null; bagsiz: string | null; hamLotsuz: string | null }>(`
      WITH RECURSIVE ${AILE}, ${AYAK}, ${OPERASYON},
      sevk AS (
        SELECT f.ana_id, sum(h.miktar) FILTER (WHERE h.parti_id IS NULL) AS lotsuz FROM stok_hareketi h JOIN aile f ON f.emir_id = h.uretim_emri_id JOIN kapsam c ON c.ana_id = f.ana_id
        WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'sevk' AND NOT EXISTS (SELECT FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) GROUP BY 1
      ),
      harcama AS (
        SELECT f.ana_id, y.malzeme_id, y.parti_id, -sum(y.miktar) AS miktar FROM ayak y JOIN aile f ON f.emir_id = y.uretim_emri_id JOIN stok_hareketi h ON h.id = y.hareket_id
          JOIN stok_hareketi o ON o.id = COALESCE(h.geri_alinan_id, h.id)
        WHERE y.statu_id IS NULL AND (o.tur = 'cikis' AND o.cikis_nedeni <> 'sevk' OR o.tur = 'transfer' AND (o.kaynak_statu_id IS NULL) <> (o.hedef_statu_id IS NULL)) GROUP BY 1, 2, 3
      ),
      ad AS (SELECT m.no, COALESCE(m.stok_kodu, m.no::text) AS kod FROM malzeme_katalog_karti m WHERE m.tur <> 'hizmet')
      SELECT (SELECT e.emir_no FROM uretim_emri e WHERE e.id = s.ana_id) AS emir, COALESCE(trim_scale(s.lotsuz), 0)::text AS lotsuz,
        (SELECT string_agg(o.op_no::text, ', ' ORDER BY o.op_no) FROM op_sayi o WHERE o.ana_id = s.ana_id AND NOT o.kontrol_disi AND o.saglam = 0) AS oplar,
        (SELECT string_agg(DISTINCT a.kod, ', ') FROM uretim_emirleri_is_emri_bileseni b JOIN rota_isi r ON r.id = b.is_emri_id AND r.ana_id = s.ana_id JOIN ad a ON a.no = b.malzeme_no
          WHERE NOT EXISTS (SELECT FROM harcama x WHERE x.ana_id = s.ana_id AND x.malzeme_id = b.malzeme_no AND x.miktar > 0)) AS bagsiz,
        (SELECT string_agg(DISTINCT a.kod, ', ') FROM harcama x JOIN ad a ON a.no = x.malzeme_id WHERE x.ana_id = s.ana_id AND x.parti_id IS NULL AND x.miktar > 0
          AND EXISTS (SELECT FROM stok_parti p WHERE p.malzeme_id = x.malzeme_id)) AS "hamLotsuz"
      FROM sevk s ORDER BY 1`);
    const [disi] = await vt.sorgu<{ n: number }>(KAPSAM_DISI);
    return {
      denetlenen: satirlar.length, birim: 'sevk edilen emir',
      bulgular: satirlar.flatMap((s) => [
        ...(Number(s.lotsuz) > 0 ? [{ yer: `emir ${s.emir}`, beklenen: 'ürünün lotu yazılı', gelen: `${s.lotsuz} adet lotsuz` }] : []),
        ...(s.oplar === null ? [] : [{ yer: `emir ${s.emir}`, beklenen: 'her operasyonda sağlam sayım', gelen: `OP ${s.oplar} kaydı yok` }]),
        ...(s.bagsiz === null ? [] : [{ yer: `emir ${s.emir}`, beklenen: 'hammadde çıkışı emre yazılı', gelen: `${s.bagsiz} çıkışı yok` }]),
        ...(s.hamLotsuz === null ? [] : [{ yer: `emir ${s.emir}`, beklenen: 'hammaddenin lotu yazılı', gelen: `${s.hamLotsuz} lotsuz harcandı` }]),
      ]),
      notlar: (disi?.n ?? 0) > 0 ? [`${String(disi?.n)} emir kapsam dışı`] : [],
    };
  },
});
