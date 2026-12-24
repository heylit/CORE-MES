import { kural } from '../kural.ts';

interface Fark extends Record<string, unknown> { yer: string; beklenen: string; gelen: string }

// Aynı miktar her belgede aynıdır: satış satırı birim x katsayı, mal kabul satırı stok hareketi, satın alma teslimi mal kabul satırı.
// Kaydın tuttuğu basamaktan küçük fark yuvarlamadır. Hizmet siparişinin (fason) birimi dönen parçanınki değildir; o satır yalnız
// karşılığı yazılmış mı diye bakılır: kart adetle, hizmet kg ile alınıyorsa stok karşılığı boş kalamaz (4828).
// Fason dönüşünün satırı lot başına bir hareket yazar ve sonuncusuna bağlanır: aynı dönüşün hareketleri birlikte sayılır.
export default kural({
  no: 'K13', ad: 'Kilogram, adet ve sipariş birimi arasındaki çevrim her belgede aynı', an: 'durulunca', dayanak: '4828, 4839, 3332',
  async kos(vt) {
    const farklar = await vt.sorgu<Fark>(`
      WITH birim AS (
        SELECT m.no, m.tur, COALESCE(m.stok_kodu, m.no::text) AS kod, lower(btrim(m.kayit -> 'com' ->> 'birim')) AS stok, lower(btrim(m.alis_birimi)) AS alis, m.alis_katsayisi
        FROM malzeme_katalog_karti m
      ),
      teslim AS (
        SELECT t.id, t.mal_kabul_satiri_id, t.miktar, t.stok_miktar, lower(btrim(s.birim)) AS birim, s.id AS siparis_satiri_id
        FROM satin_alma_teslim t JOIN satin_alma_siparis_satiri s ON s.id = t.siparis_satiri_id WHERE t.miktar > 0
      )
      SELECT 'sipariş ' || p.no || ' satır ' || s.sira AS yer, trim_scale(s.birim_miktari * s.birim_katsayisi)::text || ' (' || trim_scale(s.birim_miktari)::text || ' x ' || trim_scale(s.birim_katsayisi)::text || ')' AS beklenen,
        trim_scale(s.miktar)::text AS gelen
      FROM siparisler_siparis_satiri s JOIN siparisler_siparis p ON p.id = s.siparis_id
      WHERE s.birim_katsayisi IS NOT NULL AND s.birim_miktari IS NOT NULL AND abs(s.miktar - s.birim_miktari * s.birim_katsayisi) >= 0.001
      UNION ALL
      SELECT 'mal kabul ' || m.no || ' satır ' || k.sira, 'stok hareketi ' || trim_scale(k.sayilan_miktar)::text, trim_scale(g.miktar)::text
      FROM stok_mal_kabul_satiri k JOIN stok_mal_kabul m ON m.id = k.mal_kabul_id JOIN stok_hareketi h ON h.id = k.hareket_id
        CROSS JOIN LATERAL (
          SELECT h.miktar + COALESCE(sum(x.miktar), 0) AS miktar FROM stok_hareketi x
          WHERE k.fason_is_emri_id IS NOT NULL AND x.id < h.id AND x.zaman = h.zaman AND x.tur = h.tur AND x.malzeme_id = h.malzeme_id AND x.uretim_emri_id = h.uretim_emri_id
            AND x.aciklama = h.aciklama AND x.kaynak_statu_id IS NOT DISTINCT FROM h.kaynak_statu_id AND x.hedef_statu_id IS NOT DISTINCT FROM h.hedef_statu_id
            AND x.id > COALESCE((SELECT max(o.hareket_id) FROM stok_mal_kabul_satiri o WHERE o.mal_kabul_id = k.mal_kabul_id AND o.sira < k.sira), 0)
        ) g
      WHERE h.malzeme_id = k.malzeme_id AND abs(g.miktar - k.sayilan_miktar) >= 0.001
      UNION ALL
      SELECT 'mal kabul ' || m.no || ' satır ' || k.sira || ', ' || b.kod,
        CASE WHEN t.birim = b.alis AND b.alis_katsayisi IS NOT NULL AND b.alis <> b.stok
          THEN trim_scale(t.miktar * b.alis_katsayisi)::text || ' ' || b.stok || ' (' || trim_scale(t.miktar)::text || ' ' || t.birim || ' x ' || trim_scale(b.alis_katsayisi)::text || ')'
          ELSE trim_scale(k.sayilan_miktar)::text || ' ' || b.stok || ' (mal kabul)' END,
        COALESCE(trim_scale(t.stok_miktar)::text, trim_scale(t.miktar)::text || ' ' || t.birim || ', stok karşılığı yazılmamış')
      FROM teslim t JOIN stok_mal_kabul_satiri k ON k.id = t.mal_kabul_satiri_id JOIN stok_mal_kabul m ON m.id = k.mal_kabul_id JOIN birim b ON b.no = k.malzeme_id
      WHERE b.stok IS NOT NULL AND b.tur <> 'hizmet' AND NOT EXISTS (SELECT FROM satin_alma_teslim c WHERE c.mal_kabul_satiri_id = k.id AND c.id <> t.id)
        AND (abs(COALESCE(t.stok_miktar, CASE WHEN t.birim = b.stok THEN t.miktar END, -1) - k.sayilan_miktar) >= 0.001
          OR (t.birim = b.alis AND b.alis_katsayisi IS NOT NULL AND b.alis <> b.stok AND abs(k.sayilan_miktar - t.miktar * b.alis_katsayisi) >= 0.001))
      ORDER BY 1`);
    const [say] = await vt.sorgu<{ satis: number; kabul: number }>(`
      SELECT (SELECT count(*)::int FROM siparisler_siparis_satiri WHERE birim_katsayisi IS NOT NULL) AS satis, (SELECT count(*)::int FROM stok_mal_kabul_satiri WHERE hareket_id IS NOT NULL) AS kabul`);
    const cevrimli = await vt.sorgu<{ n: number }>("SELECT count(*)::int AS n FROM satin_alma_teslim WHERE stok_miktar IS NOT NULL AND stok_miktar <> miktar");
    return {
      denetlenen: (say?.satis ?? 0) + (say?.kabul ?? 0), birim: 'belge satırı', bulgular: farklar,
      notlar: [`${String(say?.satis ?? 0)} çevrimli satış satırı, ${String(cevrimli[0]?.n ?? 0)} çevrimli mal kabul`],
    };
  },
});
